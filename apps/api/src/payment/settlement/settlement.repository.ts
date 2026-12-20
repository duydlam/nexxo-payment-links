// nexxo-fp: 412242fd
import { In, type EntityManager } from 'typeorm';

import { OUTBOX_KIND, OUTBOX_STATUS } from '../../outbox/outbox.constants';

import {
  PaymentAttemptEntity,
  PaymentOutboxEntity,
  PaymentReceiptEntity,
  PaymentReconciliationEntity,
} from '../entities';
import { ATTEMPT_STATUS } from '../payment.constants';
import type { AttemptStatus, PaymentJob, PaymentOutcome } from '../payment.types';

// Always use the caller's transaction. Receipt, invoice, attempt and job locks
// must remain on the same connection until the state transition commits.
export const ownsJob = async (tx: EntityManager, job: PaymentJob): Promise<boolean> => {
  const row = await tx.getRepository(PaymentOutboxEntity).findOne({
    select: { id: true },
    where: {
      id: job.id,
      attempt_id: job.attempt_id,
      claim_id: job.claim_id,
      status: OUTBOX_STATUS.PROCESSING,
    },
    lock: { mode: 'pessimistic_write' },
  });
  if (!row) return false;
  // Check time after acquiring the row lock, including any time spent waiting.
  return tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder('job')
    .where('job.id = :id', { id: job.id })
    .andWhere('job.locked_until > clock_timestamp()')
    .getExists();
};

export const finishOutbox = async (
  tx: EntityManager,
  id: string,
  status: 'DONE' | 'SKIPPED',
): Promise<void> => {
  await tx
    .getRepository(PaymentOutboxEntity)
    .update(id, { status, claim_id: null, locked_until: null });
};

export const recoverOutbox = async (tx: EntityManager, id: string) => {
  // The conditional update also prevents a second event when settlement
  // reaches this record twice in the same transaction.
  const result = await tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder()
    .update()
    .set({ status: OUTBOX_STATUS.RECOVERED, claim_id: null, locked_until: null })
    .where({ id, status: OUTBOX_STATUS.FAILED })
    .returning(['kind', 'retries', 'recoveries', 'last_error'])
    .execute();
  return result.raw[0] as
    Pick<PaymentOutboxEntity, 'kind' | 'retries' | 'recoveries' | 'last_error'> | undefined;
};

export const canRecover = async (tx: EntityManager, id: string, recoveryClaimId: string) => {
  return tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder('job')
    .where({
      id,
      claim_id: recoveryClaimId,
      status: In([OUTBOX_STATUS.FAILED, OUTBOX_STATUS.DONE, OUTBOX_STATUS.RECOVERED]),
    })
    .andWhere('job.recover_at > clock_timestamp()')
    .getExists();
};

export const finishAttempt = async (
  tx: EntityManager,
  attemptId: string,
  status: AttemptStatus,
  transactionId: string | null,
) => {
  await tx.getRepository(PaymentAttemptEntity).update(attemptId, {
    status,
    transaction_id: transactionId,
    finished_at: () => 'clock_timestamp()',
  });
};

export const insertReceipt = async (
  tx: EntityManager,
  attemptId: string,
  transactionId: string,
  outcome: PaymentOutcome,
  receivedAt: Date,
) => {
  await tx
    .getRepository(PaymentReceiptEntity)
    .createQueryBuilder()
    .insert()
    .values({
      attempt_id: attemptId,
      transaction_id: transactionId,
      outcome,
      received_at: receivedAt,
    })
    .updateEntity(false)
    .execute();
};

export const clearRecovery = async (tx: EntityManager, attemptId: string) => {
  await tx.getRepository(PaymentOutboxEntity).update(
    {
      attempt_id: attemptId,
      kind: OUTBOX_KIND.MOCK_PROVIDER_RESULT,
      status: In([OUTBOX_STATUS.DONE, OUTBOX_STATUS.RECOVERED]),
    },
    { recover_at: null },
  );
};

export const pendingAttempt = (tx: EntityManager, invoice_id: string) => {
  return tx
    .getRepository(PaymentAttemptEntity)
    .findOne({ select: { id: true }, where: { invoice_id, status: ATTEMPT_STATUS.PENDING } });
};

export const attemptInvoice = (tx: EntityManager, id: string) => {
  return tx
    .getRepository(PaymentAttemptEntity)
    .findOne({ select: { invoice_id: true }, where: { id } });
};

export const lockAttempt = (tx: EntityManager, id: string) => {
  return tx.getRepository(PaymentAttemptEntity).findOne({
    select: { id: true, status: true, method: true, timeout_at: true, transaction_id: true },
    where: { id },
    lock: { mode: 'pessimistic_write' },
  });
};

export const lockJobs = (tx: EntityManager, attemptId: string) => {
  return tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder('job')
    .select(['job.id', 'job.kind', 'job.status', 'job.recoveries'])
    .where('job.attempt_id = :attemptId', { attemptId })
    .orderBy('job.id', 'ASC')
    .setLock('pessimistic_write')
    .getMany();
};

export const orderedReceipts = (tx: EntityManager, attempt_id: string) => {
  return tx.getRepository(PaymentReceiptEntity).find({
    select: {
      receipt_sequence: true,
      transaction_id: true,
      outcome: true,
      received_at: true,
      processed_at: true,
    },
    where: { attempt_id },
    order: { received_at: 'ASC', receipt_sequence: 'ASC' },
  });
};

export const deliveryCandidate = async (tx: EntityManager, job: PaymentJob) => {
  return tx
    .getRepository(PaymentAttemptEntity)
    .createQueryBuilder('a')
    .innerJoin(PaymentOutboxEntity, 'job', 'job.attempt_id = a.id')
    .select('a.outcome', 'outcome')
    .addSelect('EXISTS (SELECT 1 FROM receipts r WHERE r.attempt_id = a.id)', 'received')
    .where('a.id = :attemptId', { attemptId: job.attempt_id })
    .andWhere('job.id = :id AND job.claim_id = :claimId', { id: job.id, claimId: job.claim_id })
    .andWhere('job.status = :status AND job.locked_until > clock_timestamp()', {
      status: OUTBOX_STATUS.PROCESSING,
    })
    .getRawOne<{ outcome: PaymentOutcome; received: boolean }>();
};

export const hasReceipt = (tx: EntityManager, attempt_id: string) => {
  return tx.getRepository(PaymentReceiptEntity).existsBy({ attempt_id });
};

export const noteReconciliation = async (
  tx: EntityManager,
  attemptId: string,
  transactionId: string,
  reason: string,
): Promise<void> => {
  await tx
    .getRepository(PaymentReconciliationEntity)
    .createQueryBuilder()
    .insert()
    .values({ attempt_id: attemptId, transaction_id: transactionId, reason })
    .orIgnore()
    .updateEntity(false)
    .execute();
};

export const markProcessed = async (tx: EntityManager, sequence: string): Promise<void> => {
  await tx
    .getRepository(PaymentReceiptEntity)
    .update(sequence, { processed_at: () => 'clock_timestamp()' });
};
