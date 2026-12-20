// nexxo-fp: 8dce6e76
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { OUTBOX_KIND } from '../outbox/outbox.constants';
import { databaseTime } from '../persistence/database-time';
import { lock } from '../persistence/transaction-lock';

import { MockProviderService } from './mock-provider.service';
import { PaymentSettlementService } from './payment-settlement.service';
import type { PaymentJob } from './payment.types';
import * as settlement from './settlement.repository';

@Injectable()
export class ProviderDeliveryService {
  constructor(
    private readonly db: DataSource,
    private readonly provider: MockProviderService,
    private readonly settlement: PaymentSettlementService,
  ) {}
  /** Handles a claimed outbox item. Provider receipts commit before business settlement. */
  async handle(job: PaymentJob): Promise<void> {
    if (job.kind === OUTBOX_KIND.MOCK_PROVIDER_RESULT) {
      // The provider commits its charge independently before receipt delivery.
      // Do not hold a database connection while preparing it.
      const candidate = await settlement.deliveryCandidate(this.db.manager, job);
      if (candidate && !candidate.received) {
        await this.provider.prepareCharge(job.attempt_id, candidate.outcome);
      }
      await this.db.transaction(async (tx) => {
        await lock(tx, `receipt:${job.attempt_id}`);
        if (!(await settlement.ownsJob(tx, job))) return;
        if (await settlement.hasReceipt(tx, job.attempt_id)) return;
        if (!candidate) return;
        const result = await this.provider.result(tx, job.attempt_id);
        const receivedAt = await databaseTime(tx);
        if (!(await settlement.ownsJob(tx, job))) return;
        await settlement.insertReceipt(
          tx,
          job.attempt_id,
          result.transactionId,
          result.outcome,
          receivedAt,
        );
      });
    }
    await this.settlement.settleWorker(job.attempt_id, job);
  }
}
