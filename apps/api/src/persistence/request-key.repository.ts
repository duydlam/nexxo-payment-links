// nexxo-fp: 9896959b
import { createHash } from 'node:crypto';
import { IsNull, type EntityManager } from 'typeorm';

import { RequestKeyEntity } from './request-key.entity';
import { lock } from './transaction-lock';
const digest = (data: unknown) => {
  return createHash('sha256').update(JSON.stringify(data)).digest('hex');
};

type Decision = { resultId?: string; rejection?: string };

// Callers supply a fixed set of scalar fields. Normalize their order so the
// client's JSON property order has no effect on request identity.
export const requestKey = async (
  tx: EntityManager,
  scope: string,
  key: string,
  payload: unknown,
): Promise<Decision & { hash: string; mismatch: boolean }> => {
  const hash = digest([scope, key]);
  const body = digest(
    payload && typeof payload === 'object'
      ? Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))
      : payload,
  );
  await lock(tx, 'key:' + hash);
  const keys = tx.getRepository(RequestKeyEntity);
  await keys
    .createQueryBuilder()
    .insert()
    .values({ hash, scope, payload_hash: body })
    .orIgnore()
    .updateEntity(false)
    .execute();
  const row = await keys.findOneOrFail({
    where: { hash },
    select: { payload_hash: true, result_id: true, rejection: true },
    lock: { mode: 'pessimistic_write' },
  });
  return {
    hash,
    mismatch: row.payload_hash !== body,
    resultId: row.result_id ?? undefined,
    rejection: row.rejection ?? undefined,
  };
};

export const saveKey = async (tx: EntityManager, hash: string, decision: Decision) => {
  if (Boolean(decision.resultId) === Boolean(decision.rejection))
    throw new Error('Expected exactly one request decision');
  const result = await tx
    .getRepository(RequestKeyEntity)
    .update(
      { hash, result_id: IsNull(), rejection: IsNull() },
      { result_id: decision.resultId ?? null, rejection: decision.rejection ?? null },
    );
  if (result.affected !== 1) throw new Error('Request decision already finalized');
};
