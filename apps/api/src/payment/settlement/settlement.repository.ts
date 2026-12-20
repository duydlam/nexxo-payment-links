// nexxo-fp: 412242fd
import { OUTBOX_STATUS } from '../../outbox/outbox.constants';
import type { EntityManager } from 'typeorm';

import { PaymentAttemptEntity, PaymentOutboxEntity, PaymentReceiptEntity } from '../entities';
import { ATTEMPT_STATUS } from '../payment.constants';
import type { AttemptStatus, PaymentJob, PaymentOutcome } from '../payment.types';

// Always use the caller's transaction. Receipt, invoice, attempt and job locks
// must remain on the same connection until the state transition commits.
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

export const markProcessed = async (tx: EntityManager, sequence: string): Promise<void> => {
  await tx
    .getRepository(PaymentReceiptEntity)
    .update(sequence, { processed_at: () => 'clock_timestamp()' });
};
