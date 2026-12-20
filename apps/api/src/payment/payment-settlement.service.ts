// nexxo-fp: c9bd76a3
import { Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { audit, lock, settings } from '../shared';
import { setInvoiceStatus, invoiceById, databaseTime, type InvoiceRow } from './payment.repository';
import { registrationWait } from './payment-admission-pool';
import type { AttemptStatus, InvoiceStatus, PaymentJob, PaymentOutcome } from './payment.types';

import * as settlement from './settlement.repository';
import { recordReceipts } from './receipt-classification';

@Injectable()
export class PaymentSettlementService {
  constructor(private readonly db: DataSource) {}

  /** Refreshes an authorized invoice without calling the provider. */
  async refresh(invoiceId: string, source: 'api' | 'sweep' = 'api'): Promise<void> {
    let registrationWindowPassed = false;
    for (;;) {
      const wait = await this.db.transaction(async (tx) => {
        await lock(tx, `intake:${invoiceId}`);
        const pending = await settlement.pendingAttempt(tx, invoiceId);
        if (pending) await lock(tx, `receipt:${pending.id}`);
        const invoice = await invoiceById(tx, invoiceId, true);
        if (pending) {
          await this.settleLocked(tx, invoice, pending.id, source);
        } else if (invoice.status === 'unpaid') {
          const now = await databaseTime(tx);
          if (now < invoice.expires_at) return 0;
          // Let requests received before expiry register their shared lock first.
          // Release the exclusive lock while waiting so registration can proceed.
          const remaining = registrationWait(invoice.expires_at, now);
          if (!registrationWindowPassed && remaining > 0) return remaining;
          await setInvoiceStatus(tx, invoiceId, 'expired');
          await audit(tx, 'INVOICE_EXPIRED', {
            invoiceId,
            merchantId: invoice.merchant_id,
            reason: 'link_expired',
            details: {
              actor: source,
              before: 'unpaid',
              after: 'expired',
              amount: invoice.amount,
              currency: invoice.currency,
            },
          });
        }
        return 0;
      });
      if (!wait) return;
      await new Promise((resolve) => setTimeout(resolve, wait));
      registrationWindowPassed = true;
    }
  }

  /** Stores one actual provider delivery, including repetitions. Used by provider adapters and tests. */
  async receive(
    attemptId: string,
    transactionId: string,
    outcome: PaymentOutcome,
    receivedAt: Date,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lock(tx, `receipt:${attemptId}`);
      await settlement.insertReceipt(tx, attemptId, transactionId, outcome, receivedAt);
      await settlement.clearRecovery(tx, attemptId);
    });
  }

  /** Applies a stored receipt after a scheduled recovery has been admitted. */
  async recover(attemptId: string, claimId?: string): Promise<void> {
    await this.settle(attemptId, 'recovery', undefined, claimId);
  }

  /** Settles a claimed worker job after provider receipt persistence. */
  async settleWorker(attemptId: string, job: PaymentJob): Promise<void> {
    await this.settle(attemptId, 'worker', job);
  }

  private async settle(
    attemptId: string,
    actor: 'worker' | 'recovery',
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await lock(tx, `receipt:${attemptId}`);
      const attempt = await settlement.attemptInvoice(tx, attemptId);
      if (!attempt) return;
      const invoice = await invoiceById(tx, attempt.invoice_id, true);
      await this.settleLocked(tx, invoice, attemptId, actor, job, recoveryClaimId);
    });
  }

  private async settleLocked(
    tx: EntityManager,
    invoice: InvoiceRow,
    attemptId: string,
    actor: 'api' | 'sweep' | 'worker' | 'recovery',
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<void> {
    const attempt = await settlement.lockAttempt(tx, attemptId);
    if (!attempt) return;
    const outbox = await settlement.lockJobs(tx, attemptId);
    const mock = outbox.find((row) => row.kind === 'MOCK_PROVIDER_RESULT');
    const timeout = outbox.find((row) => row.kind === 'PAYMENT_TIMEOUT');
    if (!mock || !timeout) throw new Error('Payment outbox is incomplete');
    if (job && !(await settlement.ownsJob(tx, job))) return;
    if (recoveryClaimId) {
      const claim = await settlement.canRecover(tx, mock.id, recoveryClaimId);
      if (!claim) return;
    }

    const maxRecoveries = settings().recoveries;
    if (
      actor !== 'recovery' &&
      mock.status === 'FAILED' &&
      timeout.status === 'FAILED' &&
      Math.max(mock.recoveries, timeout.recoveries) >= maxRecoveries
    ) {
      return;
    }

    const receipts = await settlement.orderedReceipts(tx, attemptId);
    const now = await databaseTime(tx);
    const first = receipts.find((receipt) => !receipt.processed_at);
    const timely = first && first.received_at.getTime() < attempt.timeout_at.getTime();
    if (actor === 'sweep' && mock.status === 'FAILED' && timeout.status === 'FAILED' && timely) {
      return;
    }
    if (attempt.status === 'pending') {
      if (!timely && now < attempt.timeout_at && !first) return;
      if (invoice.status !== 'pending') return;
      const outcome = timely ? first.outcome : undefined;
      const status: AttemptStatus = outcome === 'success' ? 'succeeded' : 'failed';
      const invoiceStatus: InvoiceStatus =
        status === 'succeeded' ? 'paid' : now >= invoice.expires_at ? 'expired' : 'unpaid';
      const reason = timely ? 'provider_result' : 'timeout';
      await settlement.finishAttempt(tx, attemptId, status, timely ? first.transaction_id : null);
      await setInvoiceStatus(tx, invoice.id, invoiceStatus);
      if (timely) {
        if (mock.status === 'FAILED') {
          await this.recoverOutbox(tx, mock.id, invoice, attemptId, actor);
        } else {
          await settlement.finishOutbox(tx, mock.id, 'DONE');
        }
        await settlement.finishOutbox(tx, timeout.id, 'SKIPPED');
      } else {
        if (timeout.status === 'FAILED') {
          await this.recoverOutbox(tx, timeout.id, invoice, attemptId, actor);
        } else {
          await settlement.finishOutbox(tx, timeout.id, 'DONE');
        }
      }
      await audit(tx, status === 'succeeded' ? 'PAYMENT_SUCCEEDED' : 'PAYMENT_FAILED', {
        invoiceId: invoice.id,
        attemptId,
        merchantId: invoice.merchant_id,
        reason,
        details: {
          actor,
          before: 'pending',
          after: status,
          invoiceBefore: 'pending',
          invoiceAfter: invoiceStatus,
          method: attempt.method,
          amount: invoice.amount,
          currency: invoice.currency,
          transactionId: timely ? first.transaction_id : undefined,
          receivedAt: timely ? first.received_at.toISOString() : undefined,
        },
      });
      attempt.status = status;
      if (timely) attempt.transaction_id = first.transaction_id;
    }

    // Failed provider jobs with late receipts are left for bounded recovery.
    if (mock.status === 'FAILED' && actor !== 'recovery' && !timely) return;
    await recordReceipts(tx, invoice, attempt, receipts);
    if (job?.kind === 'MOCK_PROVIDER_RESULT') {
      await settlement.finishOutbox(tx, mock.id, 'DONE');
    } else if (actor === 'recovery' && mock.status === 'FAILED' && receipts.length) {
      await this.recoverOutbox(tx, mock.id, invoice, attemptId, actor);
    }
  }

  private async recoverOutbox(
    tx: EntityManager,
    id: string,
    invoice: InvoiceRow,
    attemptId: string,
    actor: 'api' | 'sweep' | 'worker' | 'recovery',
  ): Promise<void> {
    const row = await settlement.recoverOutbox(tx, id);
    if (!row) return;
    await audit(tx, 'OUTBOX_RECOVERED', {
      invoiceId: invoice.id,
      attemptId,
      merchantId: invoice.merchant_id,
      reason: row.kind === 'PAYMENT_TIMEOUT' ? 'timeout_recovered' : 'provider_result_recovered',
      details: {
        actor: actor === 'api' ? 'api' : 'worker',
        source: actor === 'api' ? 'api' : 'worker',
        recoveredAt: (await databaseTime(tx)).toISOString(),
        outboxId: id,
        kind: row.kind,
        before: 'FAILED',
        after: 'RECOVERED',
        retries: row.retries,
        recoveries: row.recoveries,
        lastError: row.last_error,
        amount: invoice.amount,
        currency: invoice.currency,
      },
    });
  }
}
