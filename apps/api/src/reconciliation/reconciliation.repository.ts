// nexxo-fp: 7c902237
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { InvoiceEntity } from '../invoice/invoice.entity';
import { PaymentAttemptEntity, PaymentReconciliationEntity } from '../payment/entities';
import type { Reconciliation } from './reconciliation.types';

@Injectable()
export class ReconciliationRepository {
  constructor(private readonly db: DataSource) {}
  readonly forMerchant = (merchantId: string): Promise<Reconciliation[]> => {
    return this.db
      .getRepository(PaymentReconciliationEntity)
      .createQueryBuilder('r')
      .innerJoin(PaymentAttemptEntity, 'a', 'a.id=r.attempt_id')
      .innerJoin(InvoiceEntity, 'i', 'i.id=a.invoice_id')
      .select('i.id', 'invoiceId')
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
      .getRawMany<Reconciliation>();
  };
}
