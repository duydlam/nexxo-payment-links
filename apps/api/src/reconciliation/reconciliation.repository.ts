// nexxo-fp: 7c902237
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { MERCHANT_PAGE_SIZE, type Page } from '../persistence/merchant-page';
import { InvoiceEntity } from '../invoice/invoice.entity';
import { PaymentAttemptEntity } from '../payment/entities';
import { PaymentReconciliationEntity } from './reconciliation.entity';
import type { Reconciliation } from './reconciliation.types';

@Injectable()
export class ReconciliationRepository {
  constructor(private readonly db: DataSource) {}
  readonly forMerchant = async (
    merchantId: string,
    after?: string,
  ): Promise<Page<Reconciliation>> => {
    const query = this.db
      .getRepository(PaymentReconciliationEntity)
      .createQueryBuilder('r')
      .innerJoin(PaymentAttemptEntity, 'a', 'a.id=r.attempt_id')
      .innerJoin(InvoiceEntity, 'i', 'i.id=a.invoice_id')
      .select('r.id', 'cursor')
      .addSelect('i.id', 'invoiceId')
      .addSelect('a.id', 'attemptId')
      .addSelect('r.transaction_id', 'transactionId')
      .addSelect('i.amount', 'amount')
      .addSelect('i.currency', 'currency')
      .addSelect('a.method', 'method')
      .addSelect('r.reason', 'reason')
      .addSelect('r.created_at', 'createdAt')
      .where('i.merchantId = :merchantId', { merchantId })
      .orderBy('r.created_at', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .limit(MERCHANT_PAGE_SIZE + 1);
    if (after)
      query.andWhere(
        `(r.created_at,r.id) < (
      SELECT previous.created_at,previous.id FROM reconciliations previous
      JOIN attempts pa ON pa.id=previous.attempt_id JOIN invoices pi ON pi.id=pa.invoice_id
      WHERE previous.id=:after AND pi.merchant_id=:merchantId)`,
        { after },
      );
    const rows = await query.getRawMany<Reconciliation & { cursor: string }>();
    const nextCursor =
      rows.length > MERCHANT_PAGE_SIZE ? rows[MERCHANT_PAGE_SIZE - 1].cursor : undefined;
    const items = rows
      .slice(0, MERCHANT_PAGE_SIZE)
      .map(
        ({ invoiceId, attemptId, transactionId, amount, currency, method, reason, createdAt }) => ({
          invoiceId,
          attemptId,
          transactionId,
          amount,
          currency,
          method,
          reason,
          createdAt,
        }),
      );
    return { items, nextCursor };
  };
}

export const noteReconciliation = async (
  tx: EntityManager,
  attemptId: string,
  transactionId: string,
  reason: Reconciliation['reason'],
): Promise<void> => {
  await tx
    .getRepository(PaymentReconciliationEntity)
    .createQueryBuilder()
    .insert()
    .values({ attempt_id: attemptId, transaction_id: transactionId, reason })
    .orIgnore()
    .updateEntity(false)
    .execute();
};
