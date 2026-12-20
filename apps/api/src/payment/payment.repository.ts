// nexxo-fp: b3584bc9
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { InvoiceEntity } from '../invoice/invoice.entity';
import { MerchantEntity } from '../merchant/entities/merchant.entity';
import { INVOICE_STATUS } from '../invoice/invoice.constants';
import { isPublicToken, publicLinkNotFound } from '../invoice/public-token.util';
import { OUTBOX_KIND } from '../outbox/outbox.constants';

import { PaymentAttemptEntity, PaymentOutboxEntity } from './entities';
import { ATTEMPT_STATUS } from './payment.constants';
import type { InvoiceStatus, PaymentCommand, PaymentView } from './payment.types';

export interface SettlementInvoice {
  id: string;
  merchant_id: string;
  amount: string;
  currency: string;
  status: InvoiceStatus;
  expires_at: Date;
}
export interface InvoiceRow extends Omit<SettlementInvoice, 'merchant_id'> {
  description: string;
  merchant_name: string;
}

export const lockedInvoice = async (tx: EntityManager, id: string): Promise<SettlementInvoice> => {
  const invoice = await tx.getRepository(InvoiceEntity).findOne({
    select: {
      id: true,
      merchantId: true,
      amount: true,
      currency: true,
      status: true,
      expiresAt: true,
    },
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
  if (!invoice) throw publicLinkNotFound();
  return {
    id: invoice.id,
    merchant_id: invoice.merchantId,
    amount: invoice.amount,
    currency: invoice.currency,
    status: invoice.status,
    expires_at: invoice.expiresAt,
  };
};

export const invoiceById = async (tx: EntityManager, id: string): Promise<InvoiceRow> => {
  const invoice = await tx
    .getRepository(InvoiceEntity)
    .createQueryBuilder('i')
    .innerJoin(MerchantEntity, 'm', 'm.id=i.merchantId')
    .select([
      'i.id AS id',
      'i.description AS description',
      'i.amount AS amount',
      'i.currency AS currency',
      'i.status AS status',
      'i.expiresAt AS expires_at',
      'm.displayName AS merchant_name',
    ])
    .where('i.id = :id', { id })
    .getRawOne<InvoiceRow>();
  if (!invoice) throw publicLinkNotFound();
  return invoice;
};

@Injectable()
export class PaymentRepository {
  constructor(private readonly db: DataSource) {}
  readonly invoiceId = async (token: string) => {
    if (!isPublicToken(token)) throw publicLinkNotFound();
    const row = await this.db
      .getRepository(InvoiceEntity)
      .findOne({ select: { id: true }, where: { token } });
    if (!row) throw publicLinkNotFound();
    return row.id;
  };

  readonly findAttempt = async (
    where: { id: string } | { invoice_id: string; reference: string },
  ) => {
    const attempt = await this.db
      .getRepository(PaymentAttemptEntity)
      .findOne({ select: { id: true, invoice_id: true }, where });
    if (!attempt) throw new NotFoundException('Không tìm thấy lần thanh toán');
    return attempt;
  };

  readonly view = async (attemptId: string): Promise<PaymentView> => {
    // One snapshot prevents mixing a stale attempt with a newer invoice.
    const invoice = await this.db
      .getRepository(PaymentAttemptEntity)
      .createQueryBuilder('a')
      .innerJoin(InvoiceEntity, 'i', 'i.id=a.invoice_id')
      .innerJoin(MerchantEntity, 'm', 'm.id=i.merchantId')
      .select([
        'a.reference AS reference',
        'a.status AS attempt_status',
        'i.status AS status',
        'i.amount AS amount',
        'i.currency AS currency',
        'i.description AS description',
        'i.expiresAt AS expires_at',
        'm.displayName AS merchant_name',
      ])
      .where('a.id = :attemptId', { attemptId })
      .getRawOne<
        Omit<InvoiceRow, 'id'> & {
          reference: string;
          attempt_status: PaymentView['status'];
        }
      >();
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
  };
}

export const insertAttempt = async (
  tx: EntityManager,
  invoiceId: string,
  command: PaymentCommand,
  id: string,
  reference: string,
  now: Date,
  config: { delayMs: number; timeoutMs: number },
) => {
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
  await tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder()
    .insert()
    .values([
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
    ])
    .updateEntity(false)
    .execute();
};

export const lockInvoice = async (tx: EntityManager, invoiceId: string) => {
  await tx.getRepository(InvoiceEntity).findOneOrFail({
    select: { id: true },
    where: { id: invoiceId },
    lock: { mode: 'pessimistic_write' },
  });
};

export const setInvoiceStatus = async (
  tx: EntityManager,
  invoiceId: string,
  status: InvoiceStatus,
) => {
  await tx.getRepository(InvoiceEntity).update(invoiceId, { status });
};

export const overlappingAttempt = async (
  tx: EntityManager,
  invoiceId: string,
  admittedAt: Date,
) => {
  return tx
    .getRepository(PaymentAttemptEntity)
    .createQueryBuilder('a')
    .where('a.invoice_id = :invoiceId', { invoiceId })
    .andWhere('a.created_at <= :admittedAt', { admittedAt })
    .andWhere('(a.finished_at IS NULL OR a.finished_at > :admittedAt)')
    .getExists();
};
