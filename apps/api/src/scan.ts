// nexxo-fp: d5eed5df
import { Injectable, Logger } from '@nestjs/common';
import { PaymentService } from './payment/payment.service';
import { OutboxRepository, type Claim } from './outbox/outbox.repository';

const logger = new Logger('PaymentScan');
@Injectable()
export class PaymentScan {
  constructor(
    private readonly outbox: OutboxRepository,
    private readonly payments: PaymentService,
  ) {}
  claim() {
    return this.outbox.claim();
  }
  fail(job: Claim, reason: string) {
    return this.outbox.fail(job, reason);
  }
  async recoverDue() {
    for (const job of await this.outbox.claimRecoveries()) {
      try {
        await this.payments.recover(job.attempt_id, job.claim_id);
      } catch (error) {
        await this.outbox.failRecovery(job, failureType(error));
      } finally {
        await this.outbox.releaseRecovery(job);
      }
    }
  }
  async run() {
    const jobs = await this.claim();
    // Keep capacity for API reads and independent provider transactions.
    for (let start = 0; start < jobs.length; start += 4) {
      await Promise.all(
        jobs.slice(start, start + 4).map(async (job) => {
          try {
            await this.payments.handle(job);
          } catch (error) {
            await this.fail(job, failureType(error));
          }
        }),
      );
    }
    const stale = await this.outbox.staleInvoices();
    for (const row of stale) {
      try {
        await this.payments.refresh(row.id, 'sweep');
      } catch {
        logger.warn('Invoice refresh deferred');
      }
    }
    await this.recoverDue();
  }
}

function failureType(error: unknown) {
  return error instanceof Error ? error.name : 'Processing error';
}
