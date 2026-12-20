// nexxo-fp: d5eed5df
import { Logger } from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import type { DataSource } from 'typeorm';
import type { PaymentService } from './payment/payment.service';
import type { PaymentJob } from './payment/payment.types';
import { audit, redisDatabase, settings } from './shared';

const logger = new Logger('PaymentScan');
type Processor = Pick<PaymentService, 'handle' | 'recover' | 'refresh'>;
type Claim = PaymentJob & { retries: number; status: string };

// PostgreSQL owns the work. Redis only tells one replica to begin a scan.
export class PaymentScan {
  constructor(
    private readonly db: DataSource,
    private readonly payments: Processor,
  ) {}

  async claim(): Promise<Claim[]> {
    const { leaseMs, retries, recoveryMs } = settings();
    return this.db.transaction(async (tx) => {
      const rows: Claim[] = await tx.query(
        `WITH candidates AS (
   SELECT id FROM outbox
   WHERE (status IN ('PENDING','RETRY') AND due_at<=now())
      OR (status='PROCESSING' AND locked_until<=now())
   ORDER BY due_at,id LIMIT 16 FOR UPDATE SKIP LOCKED
 ), taken AS (
   UPDATE outbox o SET
    status=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN 'FAILED' ELSE 'PROCESSING' END,
    failed_at=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN now() END,
    recover_at=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN now()+$3 * interval '1 millisecond' END,
    last_error=CASE WHEN o.status='PROCESSING' THEN 'Claim expired' ELSE last_error END,
    retries=CASE WHEN o.status='PENDING' OR retries >= $1 THEN retries ELSE retries+1 END,
    claim_id=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN NULL ELSE gen_random_uuid() END,
    locked_until=CASE WHEN o.status='PROCESSING' AND retries >= $1 THEN NULL ELSE clock_timestamp()+$2 * interval '1 millisecond' END
   FROM candidates c WHERE o.id=c.id RETURNING o.*
 ) SELECT * FROM taken`,
        [retries, leaseMs, recoveryMs],
      );
      for (const row of rows)
        if (row.status === 'FAILED' || row.retries > 0)
          await audit(tx, 'OUTBOX_' + row.status, {
            attemptId: row.attempt_id,
            details: { actor: 'system', kind: row.kind, retries: row.retries },
          });
      return rows.filter((row) => row.status === 'PROCESSING');
    });
  }

  async fail(job: Claim, reason: string) {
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
 SELECT * FROM changed`,
        [job.id, job.claim_id, exhausted ? 'FAILED' : 'RETRY', reason, delay],
      );
      if (rows.length)
        await audit(tx, exhausted ? 'OUTBOX_FAILED' : 'OUTBOX_RETRY_SCHEDULED', {
          attemptId: job.attempt_id,
          reason,
          details: { actor: 'system', kind: job.kind, retries: job.retries },
        });
    });
  }

  // Charge recovery has its own budget. A pending attempt with a timely
  // receipt needs both failures, a terminal attempt needs only the provider.
  async recoverDue() {
    const { recoveries, recoveryMs } = settings();
    const due: { id: string; attempt_id: string; claim_id: string }[] = await this.db.query(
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
 ORDER BY m.failed_at LIMIT 16 FOR UPDATE OF m SKIP LOCKED
 ), claimed AS (
 UPDATE outbox o SET recoveries=recoveries+CASE WHEN o.status='FAILED' THEN 1 ELSE 0 END,
   recover_at=clock_timestamp()+$2 * interval '1 millisecond',claim_id=gen_random_uuid()
 FROM candidates c WHERE o.id=c.id RETURNING o.id,o.attempt_id,o.claim_id)
 SELECT * FROM claimed`,
      [recoveries, recoveryMs],
    );
    for (const { id, attempt_id: attemptId, claim_id: claimId } of due) {
      try {
        await this.payments.recover(attemptId, claimId);
      } catch (error) {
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
            ) SELECT * FROM changed`,
            [id, claimId, failureType(error), recoveryMs, attemptId],
          );
          if (rows.length)
            await audit(tx, 'OUTBOX_RECOVERY_FAILED', {
              attemptId,
              reason: failureType(error),
              details: { actor: 'system', outboxId: id },
            });
        });
      } finally {
        await this.db.query('UPDATE outbox SET claim_id=NULL WHERE id=$1 AND claim_id=$2', [
          id,
          claimId,
        ]);
      }
    }
  }

  async run() {
    const jobs = await this.claim();
    // Keep capacity for API reads and independent provider transactions.
    for (let start = 0; start < jobs.length; start += 4) {
      await Promise.all(
        jobs.slice(start, start + 4).map(async (job) => {
          try {
            await this.payments.handle(job);
          } catch (error) {
            await this.fail(job, failureType(error));
          }
        }),
      );
    }
    const stale: { id: string }[] = await this.db.query(`SELECT id FROM invoices
 WHERE status='unpaid' AND expires_at<=now()
 UNION ALL SELECT a.invoice_id AS id FROM attempts a WHERE a.status='pending' AND a.timeout_at<=now()
 AND NOT EXISTS (SELECT 1 FROM outbox m JOIN outbox t ON t.attempt_id=m.attempt_id
 WHERE m.attempt_id=a.id AND m.kind='MOCK_PROVIDER_RESULT' AND t.kind='PAYMENT_TIMEOUT'
 AND m.status='FAILED' AND t.status='FAILED' AND EXISTS (
 SELECT 1 FROM receipts r WHERE r.attempt_id=a.id AND r.processed_at IS NULL AND r.received_at<a.timeout_at))
 LIMIT 100`);
    for (const row of stale) {
      try {
        await this.payments.refresh(row.id, 'sweep');
      } catch {
        logger.warn('Invoice refresh deferred');
      }
    }
    await this.recoverDue();
  }
}

function failureType(error: unknown) {
  return error instanceof Error ? error.name : 'Processing error';
}

export async function startScheduler(
  run: () => Promise<void>,
  namespace = process.env.REDIS_KEY_PREFIX ?? '',
) {
  const opts = {
    prefix: namespace + 'nexxo',
    connection: {
      host: process.env.REDIS_HOST ?? '127.0.0.1',
      port: Number(process.env.REDIS_PORT ?? 6379),
      username: process.env.REDIS_USERNAME || undefined,
      password: process.env.REDIS_PASSWORD || undefined,
      db: redisDatabase(),
      maxRetriesPerRequest: null,
    },
  };
  const queue = new Queue('payments', opts);
  const worker = new Worker('payments', run, { ...opts, concurrency: 1 });
  const logError = () => logger.error('Payment queue unavailable or scan failed');
  queue.on('error', logError);
  worker.on('error', logError);
  worker.on('failed', logError);
  await queue.upsertJobScheduler(
    'scan',
    { every: settings().intervalMs },
    { name: 'scan', opts: { removeOnComplete: 20, removeOnFail: 20 } },
  );
  return {
    queue,
    worker,
    async close() {
      await worker.close();
      await queue.close();
    },
  };
}
