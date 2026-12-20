// nexxo-fp: 412242fd
import type { EntityManager } from 'typeorm';

import { OUTBOX_KIND, OUTBOX_STATUS } from '../../outbox/outbox.constants';

import { PaymentAttemptEntity, PaymentOutboxEntity, PaymentReceiptEntity } from '../entities';
import { ATTEMPT_STATUS } from '../payment.constants';
import type { AttemptStatus, PaymentJob, PaymentOutcome } from '../payment.types';

// Always use the caller's transaction. Receipt, invoice, attempt and job locks
// must remain on the same connection until the state transition commits.
export async function ownsJob(tx: EntityManager, job: PaymentJob): Promise<boolean> {
  const [row] = await tx.query(
    `SELECT id FROM outbox WHERE id = $1 AND attempt_id = $2 AND claim_id = $3
         AND status = '${OUTBOX_STATUS.PROCESSING}' FOR UPDATE`,
    [job.id, job.attempt_id, job.claim_id],
  );
  if (!row) return false;
  // Check time after acquiring the row lock, including any time spent waiting.
  const [lease] = await tx.query(
    'SELECT locked_until > clock_timestamp() AS valid FROM outbox WHERE id = $1',
    [job.id],
  );
  return lease?.valid === true;
}

export async function finishOutbox(
  tx: EntityManager,
  id: string,
  status: 'DONE' | 'SKIPPED',
): Promise<void> {
  await tx.query(
    'UPDATE outbox SET status = $2, claim_id = NULL, locked_until = NULL WHERE id = $1',
    [id, status],
  );
}

export async function recoverOutbox(tx: EntityManager, id: string) {
  // The conditional update also prevents a second event when settlement
  // reaches this record twice in the same transaction.
  const [row] = await tx.query(
    `WITH changed AS (
         UPDATE outbox SET status='RECOVERED', claim_id=NULL, locked_until=NULL
          WHERE id=$1 AND status='${OUTBOX_STATUS.FAILED}'
          RETURNING kind, retries, recoveries, last_error
       ) SELECT * FROM changed`,
    [id],
  );
  return row;
}

export async function canRecover(tx: EntityManager, id: string, recoveryClaimId: string) {
  const [claim] = await tx.query(
    `SELECT id FROM outbox WHERE id=$1 AND claim_id=$2
          AND recover_at>clock_timestamp() AND status IN ('${OUTBOX_STATUS.FAILED}','${OUTBOX_STATUS.DONE}','${OUTBOX_STATUS.RECOVERED}')`,
    [id, recoveryClaimId],
  );
  return !!claim;
}

export async function finishAttempt(
  tx: EntityManager,
  attemptId: string,
  status: AttemptStatus,
  transactionId: string | null,
) {
  await tx.query(
    `UPDATE attempts SET status = $2, transaction_id = $3, finished_at = clock_timestamp()
         WHERE id = $1`,
    [attemptId, status, transactionId],
  );
}

export async function insertReceipt(
  tx: EntityManager,
  attemptId: string,
  transactionId: string,
  outcome: PaymentOutcome,
  receivedAt: Date,
) {
  await tx.query(
    `INSERT INTO receipts (attempt_id, transaction_id, outcome, received_at)
         VALUES ($1, $2, $3, $4)`,
    [attemptId, transactionId, outcome, receivedAt],
  );
}

export async function clearRecovery(tx: EntityManager, attemptId: string) {
  await tx.query(
    `UPDATE outbox SET recover_at=NULL
          WHERE attempt_id=$1 AND kind='${OUTBOX_KIND.MOCK_PROVIDER_RESULT}'
            AND status IN ('${OUTBOX_STATUS.DONE}','${OUTBOX_STATUS.RECOVERED}')`,
    [attemptId],
  );
}

export function pendingAttempt(tx: EntityManager, invoice_id: string) {
  return tx
    .getRepository(PaymentAttemptEntity)
    .findOne({ select: { id: true }, where: { invoice_id, status: ATTEMPT_STATUS.PENDING } });
}

export function attemptInvoice(tx: EntityManager, id: string) {
  return tx
    .getRepository(PaymentAttemptEntity)
    .findOne({ select: { invoice_id: true }, where: { id } });
}

export function lockAttempt(tx: EntityManager, id: string) {
  return tx
    .getRepository(PaymentAttemptEntity)
    .findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
}

export function lockJobs(tx: EntityManager, attemptId: string) {
  return tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder('job')
    .where('job.attempt_id = :attemptId', { attemptId })
    .orderBy('job.id', 'ASC')
    .setLock('pessimistic_write')
    .getMany();
}

export function orderedReceipts(tx: EntityManager, attempt_id: string) {
  return tx
    .getRepository(PaymentReceiptEntity)
    .find({ where: { attempt_id }, order: { received_at: 'ASC', receipt_sequence: 'ASC' } });
}

export async function deliveryCandidate(tx: EntityManager, job: PaymentJob) {
  const [candidate] = await tx.query(
    `SELECT a.outcome, EXISTS(SELECT 1 FROM receipts r WHERE r.attempt_id=a.id) AS received
           FROM attempts a JOIN outbox o ON o.attempt_id=a.id
          WHERE a.id=$1 AND o.id=$2 AND o.claim_id=$3
            AND o.status='PROCESSING' AND o.locked_until>clock_timestamp()`,
    [job.attempt_id, job.id, job.claim_id],
  );
  return candidate as { outcome: PaymentOutcome; received: boolean } | undefined;
}

export function hasReceipt(tx: EntityManager, attempt_id: string) {
  return tx.getRepository(PaymentReceiptEntity).existsBy({ attempt_id });
}

export async function noteReconciliation(
  tx: EntityManager,
  attemptId: string,
  transactionId: string,
  reason: string,
): Promise<void> {
  await tx.query(
    `INSERT INTO reconciliations (attempt_id, transaction_id, reason)
         VALUES ($1, $2, $3) ON CONFLICT (attempt_id, transaction_id) DO NOTHING`,
    [attemptId, transactionId, reason],
  );
}

export async function markProcessed(tx: EntityManager, sequence: string): Promise<void> {
  await tx.query(
    'UPDATE receipts SET processed_at = clock_timestamp() WHERE receipt_sequence = $1',
    [sequence],
  );
}
