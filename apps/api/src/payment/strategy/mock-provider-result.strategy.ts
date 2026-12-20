// nexxo-fp: e590e462
import * as jobs from '../../outbox/job.repository';
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { databaseTime } from '../../persistence/database-time';
import { lock } from '../../persistence/transaction-lock';

import { MockProviderService } from '../provider/mock-provider.service';
import { PaymentSettlementService } from '../settlement/payment-settlement.service';
import type { PaymentJob } from '../payment.types';
import * as settlement from '../settlement/settlement.repository';

import type { PaymentJobStrategy } from './payment-job.strategy';

@Injectable()
export class MockProviderResultStrategy implements PaymentJobStrategy {
  constructor(
    private readonly db: DataSource,
    private readonly provider: MockProviderService,
    private readonly settlement: PaymentSettlementService,
  ) {}

  async execute(job: PaymentJob): Promise<void> {
    const candidate = await settlement.deliveryCandidate(this.db.manager, job);
    if (candidate && !candidate.received) {
      // Provider idempotency is keyed by attempt, even after a worker crash.
      await this.provider.prepareCharge(job.attempt_id, candidate.outcome);
    }
    if (candidate) await this.persistDelivery(job);
    // Release the receipt lock and commit before attempting settlement.
    await this.settlement.settleWorker(job);
  }

  private async persistDelivery(job: PaymentJob): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lock(tx, `receipt:${job.attempt_id}`);
      if (!(await jobs.ownsJob(tx, job))) return;
      if (await settlement.hasReceipt(tx, job.attempt_id)) return;

      const result = await this.provider.result(tx, job.attempt_id);
      const receivedAt = await databaseTime(tx);
      if (!(await jobs.ownsJob(tx, job))) return;
      await settlement.insertReceipt(
        tx,
        job.attempt_id,
        result.transactionId,
        result.outcome,
        receivedAt,
      );
    });
  }
}
