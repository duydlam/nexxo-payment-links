// nexxo-fp: ff630799
import { Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { recordClaims, recordFailure, recordRecoveryFailure } from './outbox-audit';
import { paymentSettings, type PaymentSettings, settings } from '../config/payment-settings';
import { PaymentOutboxEntity } from './outbox.entity';
import type { PaymentJob } from '../payment/payment.types';

import { CLAIM_BATCH_SIZE, SWEEP_BATCH_SIZE, OUTBOX_STATUS } from './outbox.constants';

import { failurePolicy } from './claim-policy';
import { ownsJob, canRecover } from './job.repository';

export type Claim = PaymentJob & { retries: number; status: typeof OUTBOX_STATUS.PROCESSING };
export type ClaimRow =
  | Claim
  | (Omit<Claim, 'claim_id' | 'status'> & { claim_id: null; status: typeof OUTBOX_STATUS.FAILED });
export type Recovery = Pick<PaymentJob, 'id' | 'attempt_id' | 'claim_id'>;

const lockRecovery = async (tx: EntityManager, job: Recovery) => {
  const row = await tx.getRepository(PaymentOutboxEntity).findOne({
    select: { id: true },
    where: { id: job.id, attempt_id: job.attempt_id, claim_id: job.claim_id },
    lock: { mode: 'pessimistic_write' },
  });
  return !!row && canRecover(tx, job.id, job.claim_id);
};

// Keep claim selection, lease checks and retry updates atomic in PostgreSQL.
@Injectable()
export class OutboxRepository {
  constructor(
    private readonly db: DataSource,
    @Inject(paymentSettings.KEY) private readonly paymentConfig: PaymentSettings = settings(),
  ) {}
  readonly claim = async (): Promise<Claim[]> => {
    const { leaseMs, retries, recoveryMs } = this.paymentConfig;
    return this.db.transaction(async (tx) => {
      const rows: ClaimRow[] = await tx.query(
        `WITH candidates AS (
   SELECT id FROM outbox
   WHERE (status IN ('PENDING','RETRY') AND due_at<=now())
      OR (status='PROCESSING' AND locked_until<=now())
   ORDER BY due_at,id LIMIT ${CLAIM_BATCH_SIZE} FOR UPDATE SKIP LOCKED
 ), taken AS (
   UPDATE outbox o SET
    status=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN 'FAILED' ELSE 'PROCESSING' END,
    failed_at=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN now() END,
    recover_at=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN now()+$3 * interval '1 millisecond' END,
    last_error=CASE WHEN o.status='PROCESSING' THEN 'Claim expired' ELSE last_error END,
    retries=CASE WHEN o.status='PENDING' OR retries >= $1 THEN retries ELSE retries+1 END,
    claim_id=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN NULL ELSE gen_random_uuid() END,
    locked_until=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN NULL ELSE clock_timestamp()+$2 * interval '1 millisecond' END
   FROM candidates c WHERE o.id=c.id RETURNING o.id,o.attempt_id,o.kind,o.claim_id,o.retries,o.status
 ) SELECT id,attempt_id,kind,claim_id,retries,status FROM taken`,
        [retries, leaseMs, recoveryMs],
      );
      await recordClaims(tx, rows);
      return rows.filter((row): row is Claim => row.status === OUTBOX_STATUS.PROCESSING);
    });
  };

  readonly fail = async (job: Claim, reason: string) => {
    const { status, delayMs } = failurePolicy(job.retries, this.paymentConfig);
    const exhausted = status === OUTBOX_STATUS.FAILED;
    const next = () => "clock_timestamp()+:delayMs * interval '1 millisecond'";
    await this.db.transaction(async (tx) => {
      if (!(await ownsJob(tx, job))) return;
      const result = await tx
        .getRepository(PaymentOutboxEntity)
        .createQueryBuilder()
        .update()
        .set({
          status,
          last_error: reason,
          claim_id: null,
          locked_until: null,
          due_at: exhausted ? undefined : next,
          failed_at: exhausted ? () => 'clock_timestamp()' : null,
          recover_at: exhausted ? next : null,
        })
        .where({ id: job.id, claim_id: job.claim_id, status: OUTBOX_STATUS.PROCESSING })
        .andWhere('locked_until > clock_timestamp()')
        .setParameter('delayMs', delayMs)
        .execute();
      if (result.affected) await recordFailure(tx, job, reason, exhausted);
    });
  };

  // Charge recovery has its own budget. A pending attempt with a timely
  // receipt needs both failures, a terminal attempt needs only the provider.
  readonly claimRecoveries = async (): Promise<Recovery[]> => {
    const { recoveries, recoveryMs } = this.paymentConfig;
    return this.db.query(
      `WITH candidates AS (
 SELECT m.id FROM outbox m JOIN attempts a ON a.id=m.attempt_id
 JOIN outbox t ON t.attempt_id=m.attempt_id AND t.kind='PAYMENT_TIMEOUT'
 WHERE m.kind='MOCK_PROVIDER_RESULT'
 AND (
   (m.status='FAILED' AND m.recoveries<$1
     AND coalesce(m.recover_at,m.failed_at+$2 * interval '1 millisecond')<=now()
     AND (a.status<>'pending' OR (t.status='FAILED'
       AND greatest(m.failed_at,t.failed_at)+$2 * interval '1 millisecond'<=now())))
   OR (m.status IN ('DONE','RECOVERED') AND a.status<>'pending'
     AND coalesce(m.recover_at,m.due_at)<=now())
 )
 AND EXISTS(SELECT 1 FROM receipts r WHERE r.attempt_id=a.id AND r.processed_at IS NULL
   AND (a.status<>'pending' OR r.received_at<a.timeout_at))
 ORDER BY coalesce(m.recover_at,m.failed_at,m.due_at),m.id LIMIT ${CLAIM_BATCH_SIZE} FOR UPDATE OF m SKIP LOCKED
 ), claimed AS (
 UPDATE outbox o SET recoveries=recoveries+CASE WHEN o.status='FAILED' THEN 1 ELSE 0 END,
   recover_at=clock_timestamp()+$2 * interval '1 millisecond',claim_id=gen_random_uuid()
 FROM candidates c WHERE o.id=c.id RETURNING o.id,o.attempt_id,o.claim_id)
 SELECT id,attempt_id,claim_id FROM claimed`,
      [recoveries, recoveryMs],
    );
  };

  readonly failRecovery = async (job: Recovery, reason: string) => {
    const { recoveryMs } = this.paymentConfig;
    await this.db.transaction(async (tx) => {
      if (!(await lockRecovery(tx, job))) return;
      const result = await tx
        .getRepository(PaymentOutboxEntity)
        .createQueryBuilder()
        .update()
        .set({
          status: OUTBOX_STATUS.FAILED,
          failed_at: () => "CASE WHEN status='FAILED' THEN failed_at ELSE clock_timestamp() END",
          recoveries: () => "CASE WHEN status='FAILED' THEN recoveries ELSE 0 END",
          last_error: reason,
          claim_id: null,
          locked_until: null,
          recover_at: () => "clock_timestamp()+:recoveryMs * interval '1 millisecond'",
        })
        .where({ id: job.id, claim_id: job.claim_id })
        .andWhere('recover_at > clock_timestamp()')
        .andWhere(
          'EXISTS (SELECT 1 FROM receipts WHERE attempt_id=:attemptId AND processed_at IS NULL)',
        )
        .setParameters({ recoveryMs, attemptId: job.attempt_id })
        .execute();
      if (result.affected) await recordRecoveryFailure(tx, job, reason);
    });
  };

  readonly releaseRecovery = async (job: Recovery) => {
    await this.db.transaction(async (tx) => {
      if (!(await lockRecovery(tx, job))) return;
      await tx
        .getRepository(PaymentOutboxEntity)
        .update({ id: job.id, claim_id: job.claim_id }, { claim_id: null });
    });
  };

  readonly staleInvoices = (): Promise<{ id: string }[]> => {
    // Prioritize the oldest deadlines. An exhausted pair awaiting manual
    // intervention must not occupy a slot on every subsequent scan.
    return this.db.query(
      `SELECT id FROM (
         SELECT id, expires_at AS due FROM invoices
         WHERE status='unpaid' AND expires_at<=now()
         UNION ALL
         SELECT a.invoice_id AS id, a.timeout_at AS due FROM attempts a
         WHERE a.status='pending' AND a.timeout_at<=now()
           AND NOT EXISTS (
             SELECT 1 FROM outbox m JOIN outbox t ON t.attempt_id=m.attempt_id
             WHERE m.attempt_id=a.id AND m.kind='MOCK_PROVIDER_RESULT' AND t.kind='PAYMENT_TIMEOUT'
               AND m.status='FAILED' AND t.status='FAILED'
               AND (greatest(m.recoveries,t.recoveries)>=$1 OR EXISTS (
                 SELECT 1 FROM receipts r WHERE r.attempt_id=a.id
                   AND r.processed_at IS NULL AND r.received_at<a.timeout_at
               ))
           )
       ) AS stale ORDER BY due,id LIMIT ${SWEEP_BATCH_SIZE}`,
      [this.paymentConfig.recoveries],
    );
  };
}
