// nexxo-fp: 5fea03b5
import { Injectable, Logger } from '@nestjs/common';

import { PaymentService } from '../payment/payment.service';
import { runInBatches } from '../persistence/batch.util';

import { PAYMENT_JOB_CONCURRENCY } from './outbox.constants';
import { OutboxRepository, type Claim, type Recovery } from './outbox.repository';

@Injectable()
export class PaymentScan {
  private readonly logger = new Logger(PaymentScan.name);
  constructor(
    private readonly outbox: OutboxRepository,
    private readonly payments: PaymentService,
  ) {}

  async run(): Promise<void> {
    await runInBatches(await this.claim(), PAYMENT_JOB_CONCURRENCY, (job) =>
      this.processClaim(job),
    );
    await this.refreshStaleInvoices();
    await this.recoverDue();
  }

  claim(): Promise<Claim[]> {
    return this.outbox.claim();
  }
  fail(job: Claim, reason: string): Promise<void> {
    return this.outbox.fail(job, reason);
  }

  async recoverDue(): Promise<void> {
    // One recovery at a time so the scan cannot monopolize the database pool.
    for (const job of await this.outbox.claimRecoveries()) await this.recover(job);
  }

  private async processClaim(job: Claim): Promise<void> {
    try {
      await this.payments.handle(job);
    } catch (error) {
      await this.fail(job, failureType(error));
    }
  }

  private async refreshStaleInvoices(): Promise<void> {
    await runInBatches(
      await this.outbox.staleInvoices(),
      PAYMENT_JOB_CONCURRENCY,
      async ({ id }) => {
        try {
          await this.payments.refresh(id, 'sweep');
        } catch {
          this.logger.warn('Invoice refresh deferred');
        }
      },
    );
  }

  private async recover(job: Recovery): Promise<void> {
    try {
      await this.payments.recover(job.attempt_id, job.claim_id);
    } catch (error) {
      await this.outbox.failRecovery(job, failureType(error));
    } finally {
      await this.outbox.releaseRecovery(job);
    }
  }
}

function failureType(error: unknown): string {
  return error instanceof Error ? error.name : 'Processing error';
}
