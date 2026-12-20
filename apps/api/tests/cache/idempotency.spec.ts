// nexxo-fp: 80f5c55a
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { cacheSettings, validateCacheSettings } from '../../src/cache/cache-settings';
import { IdempotencyCacheService } from '../../src/cache/idempotency-cache.service';
import type { CacheService } from '../../src/cache/cache.service';
import { parseSnapshot, requestHash, payloadHash } from '../../src/cache/idempotency.util';
import { InvoiceIdempotencyCacheService } from '../../src/invoice/cache/invoice-idempotency-cache.service';
import { PaymentCacheService } from '../../src/payment/cache/payment-cache.service';

const good = {
  resultId: randomUUID(),
  payloadHash: payloadHash({ amount: '100', currency: 'USD' }),
  rejection: null,
};
const rejected = { ...good, resultId: null, rejection: 'pending' };
function setup() {
  const cache = { get: vi.fn(), set: vi.fn(), evict: vi.fn() };
  const shared = new IdempotencyCacheService(
    cache as unknown as CacheService,
    new ConfigService({ IDEMPOTENCY_CACHE_TTL_SECONDS: '120' }),
  );
  return {
    cache,
    invoice: new InvoiceIdempotencyCacheService(shared),
    payment: new PaymentCacheService(shared),
  };
}
describe('committed snapshots', () => {
  it('separates scopes, normalizes field order and never uses raw keys', () => {
    const { cache, invoice, payment } = setup();
    expect(good.payloadHash).toBe(payloadHash({ currency: 'USD', amount: '100' }));
    expect(invoice.key('m', 'raw-key')).not.toBe(invoice.key('n', 'raw-key'));
    const key = invoice.key('m', 'raw-key');
    expect(key).toBe('cache:idempotency:invoice:m:' + requestHash('invoice:m', 'raw-key'));
    invoice.write(key, good.payloadHash, good.resultId);
    payment.write('raw-key', rejected);
    expect(cache.set.mock.calls.map((c) => c[3])).toEqual([120, 120]);
    expect(JSON.stringify(cache.set.mock.calls)).not.toContain('raw-key');
    expect(cache.set.mock.calls[1][1]).toBe(
      'cache:idempotency:payment:' + requestHash('payment', 'raw-key'),
    );
  });
  it.each([
    '{',
    'null',
    '{}',
    ...[
      { ...good, resultId: 'broken' },
      { ...good, rejection: 'paid' },
      { ...good, payloadHash: 'broken' },
      { ...good, resultId: null },
      { ...good, other: true },
      { ...rejected, rejection: 'unknown' },
    ].map((value) => JSON.stringify(value)),
  ])('evicts malformed or ambiguous snapshot %s', async (raw) => {
    const { cache, payment } = setup();
    cache.get.mockResolvedValue(raw);
    expect(await payment.read('k')).toBeNull();
    expect(cache.evict).toHaveBeenCalledOnce();
  });
  it('keeps committed rejection scoped to payment, never slides TTL on reads', async () => {
    const { cache, invoice, payment } = setup();
    cache.get.mockResolvedValue(JSON.stringify(rejected));
    expect(await payment.read('k')).toEqual(rejected);
    expect(await invoice.read('k')).toBeNull();
    expect(cache.evict).toHaveBeenCalledOnce();
    expect(cache.set).not.toHaveBeenCalled();
    expect(parseSnapshot(JSON.stringify(good), [])).toEqual(good);
  });
  it('uses fixed defaults and rejects invalid TTLs and timeouts', () => {
    const config = { get: () => undefined } as unknown as ConfigService;
    expect(cacheSettings(config)).toEqual({
      publicTtl: 604800,
      negativeTtl: 30,
      idempotencyTtl: 86400,
      timeoutMs: 50,
    });
    for (const name of [
      'PUBLIC_PAYMENT_LINK_CACHE_TTL_SECONDS',
      'PUBLIC_PAYMENT_LINK_NEGATIVE_CACHE_TTL_SECONDS',
      'IDEMPOTENCY_CACHE_TTL_SECONDS',
      'REDIS_CACHE_TIMEOUT_MS',
    ])
      for (const raw of ['0', '-1', '0.1', '1e2', '0x10', 'no', '2147483648'])
        expect(() => validateCacheSettings({ [name]: raw })).toThrow(name);
  });
});
