// nexxo-fp: ff630799
import { Injectable } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';
import { settings } from '../config/payment-settings';
import { PaymentOutboxEntity } from '../payment/entities';
import type { PaymentJob } from '../payment/payment.types';

import { CLAIM_BATCH_SIZE, SWEEP_BATCH_SIZE, OUTBOX_STATUS } from './outbox.constants';

export type Claim = PaymentJob & { retries: number; status: string };
export type Recovery = Pick<PaymentJob, 'id' | 'attempt_id' | 'claim_id'>;

// Keep claim selection, lease checks and retry updates atomic in PostgreSQL.
@Injectable()
export class OutboxRepository {
  constructor(private readonly db: DataSource) {}
  readonly claim = async (): Promise<Claim[]> => {
    const { leaseMs, retries, recoveryMs } = settings();
    return this.db.transaction(async (tx) => {
      const rows: Claim[] = await tx.query(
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
      // Serialize audit inserts on this transaction connection.
      for (const row of rows) {
        if (row.status !== OUTBOX_STATUS.FAILED && !row.retries) continue;
        await audit(
          tx,
          row.status === OUTBOX_STATUS.FAILED
            ? AUDIT_EVENT.OUTBOX_FAILED
            : AUDIT_EVENT.OUTBOX_PROCESSING,
          {
            attemptId: row.attempt_id,
            details: { actor: 'system', kind: row.kind, retries: row.retries },
          },
        );
      }
      return rows.filter((row) => row.status === OUTBOX_STATUS.PROCESSING);
    });
  };

  readonly fail = async (job: Claim, reason: string) => {
    const cfg = settings();
    const exhausted = job.retries >= cfg.retries;
    const delay = exhausted ? cfg.recoveryMs : cfg.backoffMs * cfg.backoffFactor ** job.retries;
    await this.db.transaction(async (tx) => {
      const rows = await tx.query(
        `WITH locked AS MATERIALIZED (
 SELECT id FROM outbox WHERE id=$1 FOR UPDATE
 ), changed AS (
 UPDATE outbox SET status=$3,last_error=$4,claim_id=NULL,locked_until=NULL,
 due_at=CASE WHEN $3='RETRY' THEN clock_timestamp()+$5 * interval '1 millisecond' ELSE due_at END,
 failed_at=CASE WHEN $3='FAILED' THEN clock_timestamp() END,
 recover_at=CASE WHEN $3='FAILED' THEN clock_timestamp()+$5 * interval '1 millisecond' END
 FROM locked WHERE outbox.id=locked.id AND claim_id=$2 AND status='PROCESSING'
 AND locked_until>clock_timestamp() RETURNING outbox.id)
 SELECT id FROM changed`,
        [
          job.id,
          job.claim_id,
          exhausted ? OUTBOX_STATUS.FAILED : OUTBOX_STATUS.RETRY,
          reason,
          delay,
        ],
      );
      if (rows.length)
        await audit(
          tx,
          exhausted ? AUDIT_EVENT.OUTBOX_FAILED : AUDIT_EVENT.OUTBOX_RETRY_SCHEDULED,
          {
            attemptId: job.attempt_id,
            reason,
            details: { actor: 'system', kind: job.kind, retries: job.retries },
          },
        );
    });
  };

  // Charge recovery has its own budget. A pending attempt with a timely
  // receipt needs both failures, a terminal attempt needs only the provider.
  readonly claimRecoveries = async (): Promise<Recovery[]> => {
    const { recoveries, recoveryMs } = settings();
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
 ORDER BY m.failed_at LIMIT ${CLAIM_BATCH_SIZE} FOR UPDATE OF m SKIP LOCKED
 ), claimed AS (
 UPDATE outbox o SET recoveries=recoveries+CASE WHEN o.status='FAILED' THEN 1 ELSE 0 END,
   recover_at=clock_timestamp()+$2 * interval '1 millisecond',claim_id=gen_random_uuid()
 FROM candidates c WHERE o.id=c.id RETURNING o.id,o.attempt_id,o.claim_id)
 SELECT id,attempt_id,claim_id FROM claimed`,
      [recoveries, recoveryMs],
    );
  };

  readonly failRecovery = async (
    { id, attempt_id: attemptId, claim_id: claimId }: Recovery,
    reason: string,
  ) => {
    const { recoveryMs } = settings();
    // A fresh delivery is not a recovery. Only enter the bounded retry
    // schedule if its first settlement fails and the receipt is still pending.
    await this.db.transaction(async (tx) => {
      const rows = await tx.query(
        `WITH changed AS (
             UPDATE outbox SET status='FAILED',
               failed_at=CASE WHEN status='FAILED' THEN failed_at ELSE clock_timestamp() END,
               recoveries=CASE WHEN status='FAILED' THEN recoveries ELSE 0 END,
               last_error=$3,claim_id=NULL,locked_until=NULL,
               recover_at=clock_timestamp()+$4 * interval '1 millisecond'
             WHERE id=$1 AND claim_id=$2 AND status IN ('FAILED','DONE','RECOVERED')
               AND EXISTS (SELECT 1 FROM receipts WHERE attempt_id=$5 AND processed_at IS NULL)
             RETURNING id
            ) SELECT id FROM changed`,
        [id, claimId, reason, recoveryMs, attemptId],
      );
      if (rows.length)
        await audit(tx, AUDIT_EVENT.OUTBOX_RECOVERY_FAILED, {
          attemptId,
          reason,
          details: { actor: 'system', outboxId: id },
        });
    });
  };

  readonly releaseRecovery = async ({ id, claim_id: claimId }: Recovery) => {
    await this.db
      .getRepository(PaymentOutboxEntity)
      .update({ id, claim_id: claimId }, { claim_id: null });
  };

  readonly staleInvoices = (): Promise<{ id: string }[]> => {
    return this.db.query(`SELECT id FROM invoices
 WHERE status='unpaid' AND expires_at<=now()
 UNION ALL SELECT a.invoice_id AS id FROM attempts a WHERE a.status='pending' AND a.timeout_at<=now()
 AND NOT EXISTS (SELECT 1 FROM outbox m JOIN outbox t ON t.attempt_id=m.attempt_id
 WHERE m.attempt_id=a.id AND m.kind='MOCK_PROVIDER_RESULT' AND t.kind='PAYMENT_TIMEOUT'
 AND m.status='FAILED' AND t.status='FAILED' AND EXISTS (
 SELECT 1 FROM receipts r WHERE r.attempt_id=a.id AND r.processed_at IS NULL AND r.received_at<a.timeout_at))
 LIMIT ${SWEEP_BATCH_SIZE}`);
  };
}
