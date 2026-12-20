// nexxo-fp: f81536f5
import { In, type EntityManager } from 'typeorm';
import type { PaymentJob } from '../payment/payment.types';
import { OUTBOX_KIND, OUTBOX_STATUS } from './outbox.constants';
import { PaymentOutboxEntity } from './outbox.entity';

// Check the database clock after the lock is acquired, even if the caller waited for another writer.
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

export const enqueueAttempt = async (
  tx: EntityManager,
  id: string,
  dueAt: Date,
  timeoutAt: Date,
) => {
  await tx
    .getRepository(PaymentOutboxEntity)
    .createQueryBuilder()
    .insert()
    .values([
      {
        attempt_id: id,
        kind: OUTBOX_KIND.MOCK_PROVIDER_RESULT,
        due_at: dueAt,
      },
      {
        attempt_id: id,
        kind: OUTBOX_KIND.PAYMENT_TIMEOUT,
        due_at: timeoutAt,
      },
    ])
    .updateEntity(false)
    .execute();
};
