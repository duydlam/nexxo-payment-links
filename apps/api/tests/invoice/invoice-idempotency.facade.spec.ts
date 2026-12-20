// nexxo-fp: eea961a4
import { ConflictException, Logger, ServiceUnavailableException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { payloadHash } from '../../src/cache/idempotency.util';
import type { InvoiceIdempotencyCacheService } from '../../src/invoice/cache/invoice-idempotency-cache.service';
import { InvoiceIdempotencyFacade } from '../../src/invoice/facades/invoice-idempotency.facade';
import type { InvoiceService } from '../../src/invoice/invoice.service';

const payload = { amount: '100', currency: 'USD' as const, description: 'Demo' };
const snapshot = { payloadHash: payloadHash(payload), resultId: 'original', rejection: null };
function setup() {
  const invoices = {
    prepareCreate: vi.fn().mockResolvedValue({ key: 'key', payload }),
    createPrepared: vi.fn().mockResolvedValue('committed'),
    currentInvoice: vi.fn().mockResolvedValue({ status: 'paid' }),
    verifyResult: vi.fn().mockResolvedValue(true),
    recordCreateDecision: vi.fn(),
  };
  const cache = {
    key: vi.fn().mockReturnValue('hashed'),
    read: vi.fn().mockResolvedValue(snapshot),
    evict: vi.fn(),
    write: vi.fn(),
  };
  const facade = new InvoiceIdempotencyFacade(
    invoices as unknown as InvoiceService,
    cache as unknown as InvoiceIdempotencyCacheService,
  );
  return { invoices, cache, run: () => facade.create('merchant', 'key', payload) };
}
afterEach(() => {
  vi.restoreAllMocks();
});
describe('invoice creation facade', () => {
  it('returns the latest authorized view after audit without re-entering idempotency or touching TTL', async () => {
    const { invoices, cache, run } = setup();
    expect(await run()).toEqual({ status: 'paid' });
    expect(invoices.verifyResult).toHaveBeenCalledWith('merchant', 'original');
    expect(invoices.recordCreateDecision).toHaveBeenCalledBefore(invoices.currentInvoice);
    expect(invoices.createPrepared).not.toHaveBeenCalled();
    expect(cache.write).not.toHaveBeenCalled();
  });
  it('rejects mismatch without replacing the original decision', async () => {
    const { invoices, cache, run } = setup();
    cache.read.mockResolvedValue({ ...snapshot, payloadHash: 'other' });
    await expect(run()).rejects.toThrow(ConflictException);
    expect(invoices.recordCreateDecision).toHaveBeenCalledWith('merchant', null);
    expect(invoices.createPrepared).not.toHaveBeenCalled();
    expect(cache.write).not.toHaveBeenCalled();
  });
  it.each([true, false])('maps failed hit audit to 503, matching=%s', async (match) => {
    const { invoices, cache, run } = setup();
    vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    if (!match) cache.read.mockResolvedValue({ ...snapshot, payloadHash: 'other' });
    invoices.recordCreateDecision.mockRejectedValue(new Error('db'));
    await expect(run()).rejects.toThrow(ServiceUnavailableException);
    expect(cache.write).not.toHaveBeenCalled();
    expect(invoices.currentInvoice).not.toHaveBeenCalled();
  });
  it('evicts missing target and repopulates from committed database replay', async () => {
    const { cache, invoices, run } = setup();
    invoices.verifyResult.mockResolvedValue(false);
    await run();
    expect(cache.evict).toHaveBeenCalledBefore(invoices.createPrepared);
    expect(cache.write).toHaveBeenCalledWith('hashed', snapshot.payloadHash, 'committed');
  });
  it('surfaces a broken PostgreSQL decision after eviction without publishing a replacement', async () => {
    const { cache, invoices, run } = setup();
    invoices.verifyResult.mockResolvedValue(false);
    invoices.createPrepared.mockRejectedValue(new Error('Inconsistent invoice decision'));
    await expect(run()).rejects.toThrow('Inconsistent invoice decision');
    expect(cache.evict).toHaveBeenCalledOnce();
    expect(invoices.createPrepared).toHaveBeenCalledOnce();
    expect(cache.write).not.toHaveBeenCalled();
    expect(invoices.currentInvoice).not.toHaveBeenCalled();
  });
  it('does not publish a rolled-back decision', async () => {
    const { cache, invoices, run } = setup();
    cache.read.mockResolvedValue(null);
    invoices.createPrepared.mockRejectedValue(new Error('rollback'));
    await expect(run()).rejects.toThrow('rollback');
    expect(cache.write).not.toHaveBeenCalled();
  });
});
