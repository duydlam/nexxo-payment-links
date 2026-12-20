// nexxo-fp: 37d93650
import { describe, expect, it, vi } from 'vitest';
import type { EntityManager } from 'typeorm';
import { cleanWithCache, fixtureCacheKeys, verifyCleanup } from '../../src/scripts/cache-cleanup';
import { publicCacheKeys } from '../../src/invoice/cache/invoice-cache.keys';
import { invoiceCacheKey, paymentCacheKey } from '../../src/cache/idempotency.util';

describe('Cache cleanup', () => {
  const scope = { merchantId: 'owner', invoiceIds: ['invoice'], attemptIds: ['attempt'] };
  it('derives only fixture keys including rejected attempts with no result ID', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce([{ token: 'fixture' }])
      .mockResolvedValueOnce([
        { scope: 'invoice:owner', hash: 'create' },
        { scope: 'payment', hash: 'charge' },
        { scope: 'payment', hash: 'rejection' },
      ]);
    const tx = { getRepository: () => ({ find }) } as unknown as EntityManager;
    expect(await fixtureCacheKeys(tx, scope)).toEqual([
      ...publicCacheKeys('fixture'),
      invoiceCacheKey('owner', 'create'),
      paymentCacheKey('charge'),
      paymentCacheKey('rejection'),
    ]);
    expect(find.mock.calls[0][0].where.merchantId).toBe('owner');
    const [creation, charge, rejected] = find.mock.calls[1][0].where;
    expect(creation.result_id.value).toEqual(scope.invoiceIds);
    expect(charge.result_id.value).toEqual(scope.attemptIds);
    expect(new Set(rejected.payload_hash.value).size).toBe(8);
  });
  it('aborts on missing ownership before collecting any decision keys', async () => {
    const find = vi.fn().mockResolvedValue([]);
    await expect(
      fixtureCacheKeys({ getRepository: () => ({ find }) } as unknown as EntityManager, scope),
    ).rejects.toThrow('Invalid cleanup scope');
    expect(find).toHaveBeenCalledOnce();
  });
  it('aborts before database removal when Redis is unavailable or scope is empty', async () => {
    const remove = vi.fn();
    const cache = { timeoutMs: 1, purge: vi.fn().mockRejectedValue(new Error('unavailable')) };
    await expect(cleanWithCache(cache, [], remove)).rejects.toThrow('No scoped keys');
    await expect(cleanWithCache(cache, ['fixture'], remove)).rejects.toThrow('unavailable');
    expect(remove).not.toHaveBeenCalled();
  });
  it('propagates a failed second purge to roll back the transaction', async () => {
    const purge = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('purge'));
    const remove = vi.fn();
    await expect(cleanWithCache({ timeoutMs: 1, purge }, ['fixture'], remove)).rejects.toThrow(
      'purge',
    );
    expect(remove).toHaveBeenCalledOnce();
  });
  it('sweeps a late write after commit and preserves unrelated keys', async () => {
    const live = new Set(['fixture', 'other']);
    const cache = {
      timeoutMs: 1,
      purge: vi.fn(async (keys: string[]) => {
        keys.forEach((k) => live.delete(k));
      }),
    };
    await cleanWithCache(cache, ['fixture'], async () => {
      expect(live.has('fixture')).toBe(false);
    });
    const check = verifyCleanup(cache, ['fixture']);
    live.add('fixture');
    await check;
    expect(live).toEqual(new Set(['other']));
    expect(cache.purge).toHaveBeenCalledTimes(3);
  });
});
