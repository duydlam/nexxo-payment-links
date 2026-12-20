// nexxo-fp: c9bd76a3
import { Injectable } from '@nestjs/common';
import { setTimeout as delay } from 'node:timers/promises';
import { DataSource, EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';
import { settings } from '../config/payment-settings';
import { INVOICE_STATUS } from '../invoice/invoice.constants';
import { OUTBOX_KIND, OUTBOX_STATUS } from '../outbox/outbox.constants';
import { databaseTime } from '../persistence/database-time';
import { lock } from '../persistence/transaction-lock';

import type { PaymentAttemptEntity, PaymentOutboxEntity } from './entities';
import { registrationWait } from './payment-admission-pool';
import { ATTEMPT_STATUS } from './payment.constants';
import { setInvoiceStatus, invoiceById, type InvoiceRow } from './payment.repository';
import type { PaymentJob, PaymentOutcome } from './payment.types';
import { processReceipts } from './receipt-processing';
import { decideSettlement, type SettlementTransition } from './settlement-decision.util';
import * as settlement from './settlement.repository';

type RefreshSource = 'api' | 'sweep';
type SettlementActor = RefreshSource | 'worker' | 'recovery';
interface LockedPayment {
  tx: EntityManager;
  actor: SettlementActor;
  invoice: InvoiceRow;
  attempt: PaymentAttemptEntity;
  mock: PaymentOutboxEntity;
  timeout: PaymentOutboxEntity;
}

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
      const invoice = await invoiceById(tx, invoiceId, true);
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
    invoice: InvoiceRow,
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
      await this.applyTransition(payment, transition);
    }
    // Failed provider jobs with late receipts are left for bounded recovery.
    if (mock.status === OUTBOX_STATUS.FAILED && actor !== 'recovery' && !timely) return;
    await processReceipts(tx, invoice, attempt, receipts);
    if (job?.kind === OUTBOX_KIND.MOCK_PROVIDER_RESULT) {
      await settlement.finishOutbox(tx, mock.id, OUTBOX_STATUS.DONE);
    } else if (actor === 'recovery' && mock.status === OUTBOX_STATUS.FAILED && receipts.length) {
      await this.recoverOutbox(tx, mock.id, invoice, attemptId, actor);
    }
  }

  private async applyTransition(
    payment: LockedPayment,
    transition: SettlementTransition,
  ): Promise<void> {
    const { tx, attempt, invoice, mock, timeout, actor } = payment;
    await settlement.finishAttempt(
      tx,
      attempt.id,
      transition.attemptStatus,
      transition.transactionId,
    );
    await setInvoiceStatus(tx, invoice.id, transition.invoiceStatus);
    const timely = transition.receivedAt !== undefined;
    const completed = timely ? mock : timeout;
    if (completed.status === OUTBOX_STATUS.FAILED) {
      await this.recoverOutbox(tx, completed.id, invoice, attempt.id, actor);
    } else {
      await settlement.finishOutbox(tx, completed.id, OUTBOX_STATUS.DONE);
    }
    if (timely) await settlement.finishOutbox(tx, timeout.id, OUTBOX_STATUS.SKIPPED);
    await this.auditTransition(payment, transition);
    attempt.status = transition.attemptStatus;
    if (transition.transactionId !== null) attempt.transaction_id = transition.transactionId;
  }

  private async auditTransition(
    { tx, invoice, attempt, actor }: LockedPayment,
    transition: SettlementTransition,
  ): Promise<void> {
    const attemptId = attempt.id;
    await audit(
      tx,
      transition.attemptStatus === ATTEMPT_STATUS.SUCCEEDED
        ? AUDIT_EVENT.PAYMENT_SUCCEEDED
        : AUDIT_EVENT.PAYMENT_FAILED,
      {
        invoiceId: invoice.id,
        attemptId,
        merchantId: invoice.merchant_id,
        reason: transition.reason,
        details: {
          actor,
          before: ATTEMPT_STATUS.PENDING,
          after: transition.attemptStatus,
          invoiceBefore: INVOICE_STATUS.PENDING,
          invoiceAfter: transition.invoiceStatus,
          method: attempt.method,
          amount: invoice.amount,
          currency: invoice.currency,
          transactionId: transition.transactionId ?? undefined,
          receivedAt: transition.receivedAt?.toISOString(),
        },
      },
    );
  }
  private async recoverOutbox(
    tx: EntityManager,
    id: string,
    invoice: InvoiceRow,
    attemptId: string,
    actor: SettlementActor,
  ): Promise<void> {
    const row = await settlement.recoverOutbox(tx, id);
    if (!row) return;
    await audit(tx, AUDIT_EVENT.OUTBOX_RECOVERED, {
      invoiceId: invoice.id,
      attemptId,
      merchantId: invoice.merchant_id,
      reason:
        row.kind === OUTBOX_KIND.PAYMENT_TIMEOUT
          ? 'timeout_recovered'
          : 'provider_result_recovered',
      details: {
        actor: actor === 'api' ? 'api' : 'worker',
        source: actor === 'api' ? 'api' : 'worker',
        recoveredAt: (await databaseTime(tx)).toISOString(),
        outboxId: id,
        kind: row.kind,
        before: OUTBOX_STATUS.FAILED,
        after: OUTBOX_STATUS.RECOVERED,
        retries: row.retries,
        recoveries: row.recoveries,
        lastError: row.last_error,
        amount: invoice.amount,
        currency: invoice.currency,
      },
    });
  }
}
