// nexxo-fp: 7c902237
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import type { Reconciliation } from './reconciliation.types';

@Injectable()
export class ReconciliationRepository {
  constructor(private readonly db: DataSource) {}
  forMerchant(merchantId: string): Promise<Reconciliation[]> {
    return this.db.query(
      `SELECT i.id AS "invoiceId", a.id AS "attemptId", r.transaction_id AS "transactionId",
        i.amount, i.currency, a.method, r.reason, r.created_at AS "createdAt"
      FROM reconciliations r JOIN attempts a ON a.id=r.attempt_id
      JOIN invoices i ON i.id=a.invoice_id WHERE i.merchant_id=$1
      ORDER BY r.created_at DESC,r.id DESC`,
      [merchantId],
    );
  }
}
