// nexxo-fp: 3a589637
import * as jobs from '../../outbox/job.repository';
import type { EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../../audit/audit.constants';
import { audit } from '../../audit/audit.repository';
import { INVOICE_STATUS } from '../../invoice/invoice.constants';
import { OUTBOX_KIND, OUTBOX_STATUS } from '../../outbox/outbox.constants';
import { databaseTime } from '../../persistence/database-time';

import { ATTEMPT_STATUS } from '../payment.constants';
import { setInvoiceStatus } from '../../invoice/invoice.repository';
import type { SettlementInvoice } from '../payment.repository';
import type { SettlementTransition } from './settlement-decision.util';
import * as settlement from './settlement.repository';
import type { LockedPayment, SettlementActor } from './settlement.types';

export async function applyTransition(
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
    await recoverOutbox(tx, completed.id, invoice, attempt.id, actor);
  } else {
    await jobs.finishOutbox(tx, completed.id, OUTBOX_STATUS.DONE);
  }
  if (timely) await jobs.finishOutbox(tx, timeout.id, OUTBOX_STATUS.SKIPPED);
  await auditTransition(payment, transition);
  attempt.status = transition.attemptStatus;
  if (transition.transactionId !== null) attempt.transaction_id = transition.transactionId;
}

async function auditTransition(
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
export async function recoverOutbox(
  tx: EntityManager,
  id: string,
  invoice: SettlementInvoice,
  attemptId: string,
  actor: SettlementActor,
): Promise<void> {
  const row = await jobs.recoverOutbox(tx, id);
  if (!row) return;
  await audit(tx, AUDIT_EVENT.OUTBOX_RECOVERED, {
    invoiceId: invoice.id,
    attemptId,
    merchantId: invoice.merchant_id,
    reason:
      row.kind === OUTBOX_KIND.PAYMENT_TIMEOUT ? 'timeout_recovered' : 'provider_result_recovered',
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
