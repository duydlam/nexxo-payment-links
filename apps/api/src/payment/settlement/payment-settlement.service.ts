// nexxo-fp: c1142c42
import { Injectable } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource, EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../../audit/audit.constants';
import { audit } from '../../audit/audit.repository';
import { settings } from '../../config/payment-settings';
import { INVOICE_STATUS } from '../../invoice/invoice.constants';
import { OUTBOX_KIND, OUTBOX_STATUS } from '../../outbox/outbox.constants';
import { databaseTime } from '../../persistence/database-time';
import { lock } from '../../persistence/transaction-lock';

import { registrationWait } from '../admission/payment-admission-pool';
import { ATTEMPT_STATUS } from '../payment.constants';
import { setInvoiceStatus, lockedInvoice, type SettlementInvoice } from '../payment.repository';
import type { PaymentJob, PaymentOutcome } from '../payment.types';
import { processReceipts } from './receipt-processing';
import { decideSettlement } from './settlement-decision.util';
import * as settlement from './settlement.repository';

import { applyTransition, recoverOutbox } from './settlement-transition';
import type { LockedPayment, RefreshSource, SettlementActor } from './settlement.types';

@Injectable()
export class PaymentSettlementService {
  constructor(private readonly db: DataSource) {}

  /** Refreshes an authorized invoice without calling the provider. */
  async refresh(invoiceId: string, source: 'api' | 'sweep' = 'api'): Promise<void> {
    const wait = await this.refreshOnce(invoiceId, source, false);
    if (!wait) return;
    // Only the first read waits for in-flight registration, outside all locks.
    await delay(wait);
    await this.refreshOnce(invoiceId, source, true);
  }

  private refreshOnce(invoiceId: string, source: RefreshSource, waited: boolean): Promise<number> {
    return this.db.transaction(async (tx) => {
      await lock(tx, `intake:${invoiceId}`);
      const pending = await settlement.pendingAttempt(tx, invoiceId);
      if (pending) await lock(tx, `receipt:${pending.id}`);
      const invoice = await lockedInvoice(tx, invoiceId);
      if (pending) {
        await this.settleLocked(tx, invoice, pending.id, source);
        return 0;
      }
      if (invoice.status !== INVOICE_STATUS.UNPAID) return 0;
      const now = await databaseTime(tx);
      if (now < invoice.expires_at) return 0;
      const remaining = registrationWait(invoice.expires_at, now);
      if (!waited && remaining > 0) return remaining;
      await this.expire(tx, invoice, source);
      return 0;
    });
  }

  private async expire(
    tx: EntityManager,
    invoice: SettlementInvoice,
    source: RefreshSource,
  ): Promise<void> {
    const invoiceId = invoice.id;
    await setInvoiceStatus(tx, invoiceId, INVOICE_STATUS.EXPIRED);
    await audit(tx, AUDIT_EVENT.INVOICE_EXPIRED, {
      invoiceId,
      merchantId: invoice.merchant_id,
      reason: 'link_expired',
      details: {
        actor: source,
        before: INVOICE_STATUS.UNPAID,
        after: INVOICE_STATUS.EXPIRED,
        amount: invoice.amount,
        currency: invoice.currency,
      },
    });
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
  async settleWorker(job: PaymentJob): Promise<void> {
    await this.settle(job.attempt_id, 'worker', job);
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
      const invoice = await lockedInvoice(tx, attempt.invoice_id);
      await this.settleLocked(tx, invoice, attemptId, actor, job, recoveryClaimId);
    });
  }

  private async settleLocked(
    tx: EntityManager,
    invoice: SettlementInvoice,
    attemptId: string,
    actor: SettlementActor,
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<void> {
    const attempt = await settlement.lockAttempt(tx, attemptId);
    if (!attempt) return;
    const outbox = await settlement.lockJobs(tx, attemptId);
    const mock = outbox.find((row) => row.kind === OUTBOX_KIND.MOCK_PROVIDER_RESULT);
    const timeout = outbox.find((row) => row.kind === OUTBOX_KIND.PAYMENT_TIMEOUT);
    if (!mock || !timeout) throw new Error('Payment outbox is incomplete');
    const payment = { tx, actor, invoice, attempt, mock, timeout };
    if (!(await this.canSettle(payment, job, recoveryClaimId))) return;
    await this.applyReceipts(payment, job);
  }

  private async canSettle(
    { tx, mock, timeout, actor }: LockedPayment,
    job?: PaymentJob,
    recoveryClaimId?: string,
  ): Promise<boolean> {
    if (job && !(await settlement.ownsJob(tx, job))) return false;
    if (recoveryClaimId && !(await settlement.canRecover(tx, mock.id, recoveryClaimId)))
      return false;
    if (
      actor === 'recovery' ||
      mock.status !== OUTBOX_STATUS.FAILED ||
      timeout.status !== OUTBOX_STATUS.FAILED
    )
      return true;
    return Math.max(mock.recoveries, timeout.recoveries) < settings().recoveries;
  }

  private async applyReceipts(payment: LockedPayment, job?: PaymentJob): Promise<void> {
    const { tx, attempt, invoice, mock, timeout, actor } = payment;
    const attemptId = attempt.id;
    const receipts = await settlement.orderedReceipts(tx, attemptId);
    const now = await databaseTime(tx);
    const first = receipts.find((receipt) => !receipt.processed_at);
    const timely = first && first.received_at.getTime() < attempt.timeout_at.getTime();
    if (
      actor === 'sweep' &&
      mock.status === OUTBOX_STATUS.FAILED &&
      timeout.status === OUTBOX_STATUS.FAILED &&
      timely
    ) {
      return;
    }
    if (attempt.status === ATTEMPT_STATUS.PENDING) {
      const transition = decideSettlement({
        attemptStatus: attempt.status,
        invoiceStatus: invoice.status,
        timeoutAt: attempt.timeout_at,
        expiresAt: invoice.expires_at,
        now,
        receipt: first,
      });

      if (!transition) return;
      await applyTransition(payment, transition);
    }
    // Failed provider jobs with late receipts are left for bounded recovery.
    if (mock.status === OUTBOX_STATUS.FAILED && actor !== 'recovery' && !timely) return;
    await processReceipts(tx, invoice, attempt, receipts);
    if (job?.kind === OUTBOX_KIND.MOCK_PROVIDER_RESULT) {
      await settlement.finishOutbox(tx, mock.id, OUTBOX_STATUS.DONE);
    } else if (actor === 'recovery' && mock.status === OUTBOX_STATUS.FAILED && receipts.length) {
      await recoverOutbox(tx, mock.id, invoice, attemptId, actor);
    }
  }
}
