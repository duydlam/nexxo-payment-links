// nexxo-fp: 9c7fa4ac
import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { registrationWait } from '../payment/payment-admission-pool';
import { PaymentService } from '../payment/payment.service';
import { audit, lock, requestKey, saveKey, settings } from '../shared';
import type { CreateInvoiceDto } from './invoice.dto';
import { invoiceView, type Invoice, type InvoiceRow } from './invoice.types';
import { InvoiceRepository } from './invoice.repository';
import { isPublicToken, publicLinkNotFound } from '../merchant/public-token';

const maxAmount = '9223372036854775807';

@Injectable()
export class InvoiceService {
  constructor(
    private readonly db: DataSource,
    private readonly payments: PaymentService,
    private readonly invoices: InvoiceRepository,
  ) {}

  async list(merchantId: string): Promise<Invoice[]> {
    const stale = await this.invoices.dueForRefresh(this.db.manager, merchantId);
    for (const row of stale) await this.payments.refresh(row.id);
    const current = await this.invoices.listOwned(this.db.manager, merchantId);
    return current.map(invoiceView);
  }

  async get(merchantId: string, id: string): Promise<Invoice> {
    await this.invoices.owned(this.db.manager, merchantId, id);
    await this.payments.refresh(id);
    return invoiceView(await this.invoices.owned(this.db.manager, merchantId, id));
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
      const row = await this.invoices.create(tx, {
        merchantId,
        token: randomBytes(32).toString('hex'),
        description: payload.description,
        amount,
        currency: payload.currency,
        status,
        ttlMs: settings().linkTtlMs,
      });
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
      await this.invoices.owned(this.db.manager, merchantId, id);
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
          const row = await this.invoices.owned(tx, merchantId, id, true);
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
          const changed = await this.invoices.updateStatus(tx, id, status);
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
          return { row: changed };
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
    const find = () => this.invoices.publicByToken(this.db.manager, token);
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
}
