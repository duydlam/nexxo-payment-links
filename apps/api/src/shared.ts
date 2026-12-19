// nexxo-fp: bc6d453d
import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';

function integer(name: string, fallback: number, min = 1) {
  const value = Number(process.env[name] ?? fallback);
  if (!Number.isSafeInteger(value) || value < min)
    throw new Error('Invalid configuration for ' + name);
  return value;
}
export function redisDatabase() {
  const value = process.env.REDIS_DB;
  if (value === undefined) return process.env.NODE_ENV === 'production' ? 1 : 0;
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value)))
    throw new Error('Invalid configuration for REDIS_DB');
  return Number(value);
}

export function settings() {
  return {
    linkTtlMs: integer('PAYMENT_LINK_TTL_MS', 600000),
    delayMs: integer('MOCK_PROVIDER_DELAY_MS', 5000, 0),
    timeoutMs: integer('PAYMENT_TIMEOUT_MS', 30000),
    intervalMs: integer('PAYMENT_SCAN_INTERVAL_MS', 5000),
    leaseMs: integer('OUTBOX_LEASE_MS', 15000),
    retries: integer('OUTBOX_MAX_RETRIES', 3, 0),
    backoffMs: integer('OUTBOX_BACKOFF_MS', 5000),
    backoffFactor: integer('OUTBOX_BACKOFF_FACTOR', 2),
    recoveries: integer('OUTBOX_MAX_RECOVERIES', 3),
    recoveryMs: integer('OUTBOX_RECOVERY_MS', 60000),
  };
}

export async function lock(tx: EntityManager, name: string, shared = false) {
  const fn = shared ? 'pg_advisory_xact_lock_shared' : 'pg_advisory_xact_lock';
  await tx.query(`SELECT ${fn}(hashtextextended($1,0))`, [name]);
}

type Fields = {
  invoiceId?: string;
  attemptId?: string;
  merchantId?: string;
  reason?: string;
  details?: Record<string, unknown>;
};
export async function audit(tx: EntityManager, event: string, fields: Fields = {}) {
  await tx.query(
    `INSERT INTO audit_events(event,invoice_id,attempt_id,merchant_id,reason,details)
 VALUES ($1,$2,$3,$4,$5,$6)`,
    [
      event,
      fields.invoiceId,
      fields.attemptId,
      fields.merchantId,
      fields.reason,
      fields.details ?? {},
    ],
  );
}

function digest(data: unknown) {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
}
type Decision = { resultId?: string; rejection?: string };

// Callers supply a fixed set of scalar fields. Normalize their order so the
// client's JSON property order has no effect on request identity.
export async function requestKey(
  tx: EntityManager,
  scope: string,
  key: string,
  payload: unknown,
): Promise<Decision & { hash: string; mismatch: boolean }> {
  const hash = digest([scope, key]);
  const body = digest(
    payload && typeof payload === 'object'
      ? Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))
      : payload,
  );
  await lock(tx, 'key:' + hash);
  await tx.query(
    'INSERT INTO request_keys(hash,scope,payload_hash) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',
    [hash, scope, body],
  );
  const [row] = await tx.query('SELECT * FROM request_keys WHERE hash=$1 FOR UPDATE', [hash]);
  return {
    hash,
    mismatch: row.payload_hash !== body,
    resultId: row.result_id ?? undefined,
    rejection: row.rejection ?? undefined,
  };
}
export async function saveKey(tx: EntityManager, hash: string, decision: Decision) {
  if (Boolean(decision.resultId) === Boolean(decision.rejection))
    throw new Error('Expected exactly one request decision');
  const rows = await tx.query(
    `WITH saved AS (UPDATE request_keys SET result_id=$2,rejection=$3
 WHERE hash=$1 AND result_id IS NULL AND rejection IS NULL RETURNING hash) SELECT * FROM saved`,
    [hash, decision.resultId, decision.rejection],
  );
  if (!rows.length) throw new Error('Request decision already finalized');
}
