// nexxo-fp: b3584bc9
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { INVOICE_STATUS } from '../invoice/invoice.constants';
import { isPublicToken, publicLinkNotFound } from '../invoice/public-token.util';
import { OUTBOX_KIND } from '../outbox/outbox.constants';

import { PaymentAttemptEntity, PaymentOutboxEntity } from './entities';
import { ATTEMPT_STATUS } from './payment.constants';
import type { InvoiceStatus, PaymentCommand, PaymentView } from './payment.types';

export interface InvoiceRow {
  id: string;
  merchant_id: string;
  description: string;
  amount: string;
  currency: string;
  status: InvoiceStatus;
  expires_at: Date;
  merchant_name: string;
}

export async function invoiceById(
  tx: EntityManager,
  id: string,
  locked = false,
): Promise<InvoiceRow> {
  if (locked) {
    await lockInvoice(tx, id);
  }
  const [invoice] = await tx.query(
    `SELECT i.*, m.display_name AS merchant_name
       FROM invoices i JOIN merchants m ON m.id = i.merchant_id WHERE i.id = $1`,
    [id],
  );
  if (!invoice) throw publicLinkNotFound();
  return invoice as InvoiceRow;
}

@Injectable()
export class PaymentRepository {
  constructor(private readonly db: DataSource) {}
  async invoiceId(token: string) {
    if (!isPublicToken(token)) throw publicLinkNotFound();
    const [row] = await this.db.query('SELECT id FROM invoices WHERE token = $1', [token]);
    if (!row) throw publicLinkNotFound();
    return row.id as string;
  }
  async findAttempt(where: { id: string } | { invoice_id: string; reference: string }) {
    const attempt = await this.db
      .getRepository(PaymentAttemptEntity)
      .findOne({ select: { id: true, invoice_id: true }, where });
    if (!attempt) throw new NotFoundException('Không tìm thấy lần thanh toán');
    return attempt;
  }
  async view(attemptId: string): Promise<PaymentView> {
    // One snapshot prevents mixing a stale attempt with a newer invoice.
    const [invoice] = await this.db.query(
      `SELECT a.reference,a.status AS attempt_status,i.status,i.amount,i.currency,
              i.description,i.expires_at,m.display_name AS merchant_name
       FROM attempts a JOIN invoices i ON i.id=a.invoice_id
       JOIN merchants m ON m.id=i.merchant_id WHERE a.id=$1`,
      [attemptId],
    );
    if (!invoice) throw new NotFoundException('Không tìm thấy lần thanh toán');
    return {
      reference: invoice.reference,
      status: invoice.attempt_status,
      invoice: {
        merchantName: invoice.merchant_name,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
        status: invoice.status,
        expiresAt: invoice.expires_at.toISOString(),
      },
    };
  }
}

export async function insertAttempt(
  tx: EntityManager,
  invoiceId: string,
  command: PaymentCommand,
  id: string,
  reference: string,
  now: Date,
  config: { delayMs: number; timeoutMs: number },
) {
  await tx.getRepository(PaymentAttemptEntity).insert({
    id,
    invoice_id: invoiceId,
    reference,
    method: command.method,
    outcome: command.outcome,
    status: ATTEMPT_STATUS.PENDING,
    created_at: now,
    due_at: new Date(now.getTime() + config.delayMs),
    timeout_at: new Date(now.getTime() + config.timeoutMs),
  });
  await setInvoiceStatus(tx, invoiceId, INVOICE_STATUS.PENDING);
  await tx.getRepository(PaymentOutboxEntity).insert([
    {
      attempt_id: id,
      kind: OUTBOX_KIND.MOCK_PROVIDER_RESULT,
      due_at: new Date(now.getTime() + config.delayMs),
    },
    {
      attempt_id: id,
      kind: OUTBOX_KIND.PAYMENT_TIMEOUT,
      due_at: new Date(now.getTime() + config.timeoutMs),
    },
  ]);
}

export async function lockInvoice(tx: EntityManager, invoiceId: string) {
  await tx.query('SELECT id FROM invoices WHERE id = $1 FOR UPDATE', [invoiceId]);
}

export async function setInvoiceStatus(
  tx: EntityManager,
  invoiceId: string,
  status: InvoiceStatus,
) {
  await tx.query('UPDATE invoices SET status = $2 WHERE id = $1', [invoiceId, status]);
}

export async function overlappingAttempt(tx: EntityManager, invoiceId: string, admittedAt: Date) {
  const [overlap] = await tx.query(
    `SELECT id FROM attempts WHERE invoice_id = $1 AND created_at <= $2
           AND (finished_at IS NULL OR finished_at > $2) LIMIT 1`,
    [invoiceId, admittedAt],
  );
  return !!overlap;
}
