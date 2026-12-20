// nexxo-fp: 7de8db4b
import { createHash } from 'node:crypto';
import { isUUID } from 'class-validator';

export type Snapshot = { payloadHash: string; resultId: string | null; rejection: string | null };

const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// Keep the canonical representation compatible with existing PostgreSQL decisions.
export const requestHash = (scope: string, key: string) => digest([scope, key]);
export const payloadHash = (payload: unknown) =>
  digest(
    payload && typeof payload === 'object'
      ? Object.entries(payload).sort(([a], [b]) => a.localeCompare(b))
      : payload,
  );
export const paymentCacheKey = (hash: string) => 'cache:idempotency:payment:' + hash;
export const invoiceCacheKey = (merchantId: string, hash: string) =>
  'cache:idempotency:invoice:' + merchantId + ':' + hash;

export function parseSnapshot(raw: string, allowed: readonly string[]): Snapshot | null {
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== 'object' || Object.keys(value).length !== 3) return null;
    const { payloadHash, resultId, rejection } = value;
    if (typeof payloadHash !== 'string' || !/^[0-9a-f]{64}$/.test(payloadHash)) return null;
    const accepted = typeof resultId === 'string' && isUUID(resultId) && rejection === null;
    const rejected =
      resultId === null && typeof rejection === 'string' && allowed.includes(rejection);
    return accepted || rejected ? { payloadHash, resultId, rejection } : null;
  } catch {
    return null;
  }
}
