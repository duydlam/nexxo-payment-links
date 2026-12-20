// nexxo-fp: 9896959b
import { createHash } from 'node:crypto';
import type { EntityManager } from 'typeorm';

import { lock } from './transaction-lock';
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
