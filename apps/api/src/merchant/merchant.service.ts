// nexxo-fp: 0f9c0552
import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { registrationWait } from '../payment/payment-admission-pool';
import { PaymentService } from '../payment/payment.service';
import { audit, lock, requestKey, saveKey, settings } from '../shared';
import type { CreateInvoiceDto } from './merchant.dto';
import { invoiceView, type Invoice, type InvoiceRow, type Reconciliation } from './merchant.types';
import { isPublicToken, publicLinkNotFound } from './public-token';

const columns = 'id, token, description, amount, currency, status, expires_at, created_at';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const maxAmount = '9223372036854775807';

function invoiceNotFound(): NotFoundException {
  return new NotFoundException('Không tìm thấy invoice');
}

@Injectable()
export class MerchantService {
  constructor(
    private readonly db: DataSource,
    private readonly payments: PaymentService,
  ) {}

  private async owned(
    tx: EntityManager,
    merchantId: string,
    id: string,
    forUpdate = false,
  ): Promise<InvoiceRow> {
    if (!uuid.test(id)) throw invoiceNotFound();
    const rows: InvoiceRow[] = await tx.query(
      `SELECT ${columns} FROM invoices WHERE id=$1 AND merchant_id=$2${forUpdate ? ' FOR UPDATE' : ''}`,
      [id, merchantId],
    );
    if (!rows.length) throw invoiceNotFound();
    return rows[0];
  }

  async list(merchantId: string): Promise<Invoice[]> {
    const stale: { id: string }[] = await this.db.query(
      `SELECT i.id FROM invoices i WHERE i.merchant_id=$1 AND (
         (i.status='unpaid' AND i.expires_at<=clock_timestamp()) OR
         (i.status='pending' AND EXISTS (
           SELECT 1 FROM attempts a WHERE a.invoice_id=i.id AND a.status='pending'
             AND (a.timeout_at<=clock_timestamp() OR EXISTS (
               SELECT 1 FROM receipts r WHERE r.attempt_id=a.id AND r.processed_at IS NULL
             ))
         ))
       )`,
      [merchantId],
    );
    for (const row of stale) await this.payments.refresh(row.id);
    const current: InvoiceRow[] = await this.db.query(
      `SELECT ${columns} FROM invoices WHERE merchant_id=$1 ORDER BY created_at DESC, id DESC`,
      [merchantId],
    );
    return current.map(invoiceView);
  }

  async get(merchantId: string, id: string): Promise<Invoice> {
    await this.owned(this.db.manager, merchantId, id);
    await this.payments.refresh(id);
    return invoiceView(await this.owned(this.db.manager, merchantId, id));
  }

  private async rejectCreate(merchantId: string, reason: string): Promise<never> {
    await audit(this.db.manager, 'INVOICE_CREATE_REJECTED', {
      merchantId,
      reason,
      details: { actor: 'merchant' },
    });
    throw new BadRequestException(reason);
  }

  async create(
    merchantId: string,
    key: string | undefined,
    input: CreateInvoiceDto,
  ): Promise<Invoice> {
    if (!key?.trim()) return this.rejectCreate(merchantId, 'Idempotency-Key là bắt buộc');
    const digits = input.amount.replace(/^0+(?=\d)/, '');
    if (
      digits.length > maxAmount.length ||
      (digits.length === maxAmount.length && digits > maxAmount)
    ) {
      return this.rejectCreate(merchantId, 'Số tiền vượt giới hạn hỗ trợ');
    }
    const amount = BigInt(digits).toString();
    const payload = { amount, currency: input.currency, description: input.description.trim() };
    const decision = await this.db.transaction<{ id: string } | { error: string }>(async (tx) => {
      const request = await requestKey(tx, 'invoice:' + merchantId, key, payload);
      if (request.mismatch) {
        await audit(tx, 'INVOICE_CREATE_REJECTED', {
          merchantId,
          reason: 'Idempotency key đã dùng với nội dung khác',
          details: { actor: 'merchant' },
        });
        return { error: 'Idempotency key đã dùng với nội dung khác' };
      }
      if (request.resultId) {
        await audit(tx, 'INVOICE_CREATE_RETRY', {
          merchantId,
          invoiceId: request.resultId,
          details: { actor: 'merchant' },
        });
        return { id: request.resultId };
      }
      const status = amount === '0' ? 'paid' : 'unpaid';
      const rows: InvoiceRow[] = await tx.query(
        `INSERT INTO invoices (merchant_id,token,description,amount,currency,status,expires_at)
         VALUES ($1,$2,$3,$4,$5,$6,clock_timestamp()+($7::bigint * interval '1 millisecond'))
         RETURNING ${columns}`,
        [
          merchantId,
          randomBytes(32).toString('hex'),
          payload.description,
          amount,
          payload.currency,
          status,
          settings().linkTtlMs,
        ],
      );
      const row = rows[0];
      await saveKey(tx, request.hash, { resultId: row.id });
      await audit(tx, 'INVOICE_CREATED', {
        merchantId,
        invoiceId: row.id,
        details: {
          actor: 'merchant',
          before: null,
          after: status,
          amount,
          currency: payload.currency,
        },
      });
      return { id: row.id };
    });
    if ('error' in decision) throw new ConflictException(decision.error);
    return this.get(merchantId, decision.id);
  }

  async cancel(merchantId: string, id: string): Promise<Invoice> {
    try {
      await this.owned(this.db.manager, merchantId, id);
    } catch (error) {
      if (error instanceof NotFoundException) {
        await audit(this.db.manager, 'INVOICE_CANCEL_REJECTED', {
          merchantId,
          reason: 'invoice_not_found',
          details: { actor: 'merchant' },
        });
      }
      throw error;
    }
    await this.payments.refresh(id);
    const decide = (waited: boolean) =>
      this.db.transaction<{ row: InvoiceRow } | { error: string } | { wait: number }>(
        async (tx) => {
          await lock(tx, 'intake:' + id);
          const row = await this.owned(tx, merchantId, id, true);
          if (row.status === 'cancelled') {
            await audit(tx, 'INVOICE_CANCEL_RETRY', {
              merchantId,
              invoiceId: id,
              details: {
                actor: 'merchant',
                before: row.status,
                after: row.status,
                amount: row.amount,
                currency: row.currency,
              },
            });
            return { row };
          }
          if (row.status !== 'unpaid') {
            const reason = {
              paid: 'Invoice đã thanh toán',
              pending: 'Invoice đang xử lý',
              expired: 'Invoice đã hết hạn',
            }[row.status];
            await audit(tx, 'INVOICE_CANCEL_REJECTED', {
              merchantId,
              invoiceId: id,
              reason,
              details: {
                actor: 'merchant',
                before: row.status,
                after: row.status,
                amount: row.amount,
                currency: row.currency,
              },
            });
            return { error: reason };
          }
          // Expiration is checked under the same intake and invoice locks used by payment.
          const [{ now }] = await tx.query('SELECT clock_timestamp() AS now');
          const expired = now >= row.expires_at;
          // Expiry may have been reached since refresh. Give in-flight requests
          // the same registration window without holding the intake lock.
          const wait = registrationWait(row.expires_at, now);
          if (expired && !waited && wait > 0) return { wait };
          const status = expired ? 'expired' : 'cancelled';
          const rows: InvoiceRow[] = await tx.query(
            `WITH changed AS (UPDATE invoices SET status=$2 WHERE id=$1 RETURNING ${columns}) SELECT * FROM changed`,
            [id, status],
          );
          await audit(tx, expired ? 'INVOICE_EXPIRED' : 'INVOICE_CANCELLED', {
            merchantId,
            invoiceId: id,
            reason: expired ? 'link_expired' : undefined,
            details: {
              actor: expired ? 'system' : 'merchant',
              before: 'unpaid',
              after: status,
              amount: row.amount,
              currency: row.currency,
            },
          });
          if (expired) {
            await audit(tx, 'INVOICE_CANCEL_REJECTED', {
              merchantId,
              invoiceId: id,
              reason: 'Invoice đã hết hạn',
              details: {
                actor: 'merchant',
                before: status,
                after: status,
                amount: row.amount,
                currency: row.currency,
              },
            });
            return { error: 'Invoice đã hết hạn' };
          }
          return { row: rows[0] };
        },
      );
    let waited = false;
    for (;;) {
      const result = await decide(waited);
      if ('error' in result) throw new ConflictException(result.error);
      if ('row' in result) return invoiceView(result.row);
      await new Promise((resolve) => setTimeout(resolve, result.wait));
      waited = true;
    }
  }

  async publicInvoice(token: string) {
    if (!isPublicToken(token)) throw publicLinkNotFound();
    const find = () =>
      this.db.query(
        `SELECT i.id, m.display_name, i.description, i.amount, i.currency, i.status, i.expires_at
       FROM invoices i JOIN merchants m ON m.id=i.merchant_id WHERE i.token=$1`,
        [token],
      );
    const rows = await find();
    if (!rows.length) throw publicLinkNotFound();
    await this.payments.refresh(rows[0].id);
    const [row] = await find();
    if (!row) throw publicLinkNotFound();
    return {
      merchantName: row.display_name,
      description: row.description,
      amount: row.amount,
      currency: row.currency,
      status: row.status,
      expiresAt: row.expires_at,
    };
  }

  async reconciliations(merchantId: string): Promise<Reconciliation[]> {
    const rows = await this.db.query(
      `SELECT i.id AS invoice_id, a.id AS attempt_id, r.transaction_id, i.amount, i.currency,
              a.method, r.reason, r.created_at
       FROM reconciliations r JOIN attempts a ON a.id=r.attempt_id
       JOIN invoices i ON i.id=a.invoice_id WHERE i.merchant_id=$1
       ORDER BY r.created_at DESC, r.id DESC`,
      [merchantId],
    );
    return rows.map(
      (row: {
        invoice_id: string;
        attempt_id: string;
        transaction_id: string;
        amount: string;
        currency: Invoice['currency'];
        method: string;
        reason: Reconciliation['reason'];
        created_at: Date;
      }) => ({
        invoiceId: row.invoice_id,
        attemptId: row.attempt_id,
        transactionId: row.transaction_id,
        amount: row.amount,
        currency: row.currency,
        method: row.method,
        reason: row.reason,
        createdAt: row.created_at,
      }),
    );
  }
}
