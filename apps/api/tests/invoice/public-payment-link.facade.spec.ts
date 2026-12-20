// nexxo-fp: d8127249
import { NotFoundException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { DataSource } from 'typeorm';
import { describe, expect, it, vi } from 'vitest';

import type { CacheService } from '../../src/cache/cache.service';
import { publicCacheKeys } from '../../src/invoice/cache/invoice-cache.keys';
import {
  PublicPaymentLinkCacheService,
  type PublicPaymentLink,
} from '../../src/invoice/cache/public-payment-link-cache.service';
import { PublicPaymentLinkFacade } from '../../src/invoice/facades/public-payment-link.facade';
import type { InvoiceRepository } from '../../src/invoice/invoice.repository';
import type { InvoiceService } from '../../src/invoice/invoice.service';
import type { PaymentService } from '../../src/payment/payment.service';

const token = 'a'.repeat(64);
const invoice: PublicPaymentLink = {
  merchantName: 'Merchant',
  description: 'Order',
  amount: '100',
  currency: 'VND',
  expiresAt: new Date('2030-01-01T00:00:00.000Z'),
  status: 'unpaid',
};

function fixture() {
  const entries = new Map<string, string>();
  const cache = {
    mget: vi.fn(async (_type: string, keys: string[]) =>
      keys.map((key) => entries.get(key) ?? null),
    ),
    set: vi.fn((_type: string, key: string, value: string, ttl: number) => {
      expect(ttl).toBeGreaterThan(0);
      entries.set(key, value);
    }),
    evict: vi.fn(async (_type: string, key: string) => {
      entries.delete(key);
    }),
  };
  const config = { get: () => undefined } as unknown as ConfigService;
  const snapshots = new PublicPaymentLinkCacheService(cache as unknown as CacheService, config);
  const invoices = { publicInvoice: vi.fn(async () => invoice) };
  const repository = {
    publicId: vi.fn(async () => 'invoice-id'),
    publicStatus: vi.fn(async (): Promise<PublicPaymentLink['status'] | undefined> => 'unpaid'),
  };
  const payments = { refresh: vi.fn(async () => undefined) };
  const db = { manager: {} } as unknown as DataSource;
  const facade = new PublicPaymentLinkFacade(
    db,
    invoices as unknown as InvoiceService,
    repository as unknown as InvoiceRepository,
    payments as unknown as PaymentService,
    snapshots,
  );
  return { entries, cache, snapshots, invoices, repository, payments, facade, db };
}

describe('public payment link cache', () => {
  it('uses one hashed MGET and caches only immutable fields on a cold read', async () => {
    const f = fixture();
    const keys = publicCacheKeys(token);
    expect(keys).toHaveLength(3);
    expect(keys[0]).toMatch(/^cache:payment-link:terminal:[a-f0-9]{64}$/);
    expect(keys.every((key) => !key.includes(token))).toBe(true);
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.cache.mget).toHaveBeenCalledExactlyOnceWith('public-payment-link', keys);
    expect(f.cache.set).toHaveBeenCalledTimes(1);
    expect(f.cache.set.mock.calls[0][1]).toBe(keys[1]);
    const snapshot = JSON.parse(f.cache.set.mock.calls[0][2]);
    expect(snapshot).toEqual({
      merchantName: invoice.merchantName,
      description: invoice.description,
      amount: invoice.amount,
      currency: invoice.currency,
      expiresAt: invoice.expiresAt.toISOString(),
    });
    expect(f.cache.set.mock.calls[0][3]).toBe(604800);
  });

  it('refreshes mutable hits and promotes a live terminal status without extending immutable TTL', async () => {
    const f = fixture();
    await f.facade.publicInvoice(token);
    f.cache.set.mockClear();
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.cache.set).not.toHaveBeenCalled();
    expect(f.payments.refresh).toHaveBeenCalledWith('invoice-id');
    expect(f.repository.publicId).toHaveBeenCalledWith(f.db.manager, token);
    expect(f.repository.publicStatus).toHaveBeenCalledWith(f.db.manager, token, 'invoice-id');
    f.repository.publicStatus.mockResolvedValueOnce('paid');
    expect(await f.facade.publicInvoice(token)).toEqual({ ...invoice, status: 'paid' });
    expect(f.cache.set).toHaveBeenCalledTimes(1);
    expect(f.cache.set.mock.calls[0][1]).toBe(publicCacheKeys(token)[0]);
    f.payments.refresh.mockClear();
    f.invoices.publicInvoice.mockClear();
    expect(await f.facade.publicInvoice(token)).toEqual({ ...invoice, status: 'paid' });
    expect(f.payments.refresh).not.toHaveBeenCalled();
    expect(f.invoices.publicInvoice).not.toHaveBeenCalled();
    expect(f.cache.set).toHaveBeenCalledTimes(1);
  });

  it('prefers terminal over immutable and negative entries', async () => {
    const f = fixture();
    const [terminal, immutable, negative] = publicCacheKeys(token);
    f.entries.set(terminal, JSON.stringify({ ...invoice, status: 'cancelled' }));
    f.entries.set(
      immutable,
      JSON.stringify({
        merchantName: invoice.merchantName,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
        expiresAt: invoice.expiresAt,
      }),
    );
    f.entries.set(negative, '1');
    expect(await f.facade.publicInvoice(token)).toEqual({ ...invoice, status: 'cancelled' });
    expect(f.repository.publicId).not.toHaveBeenCalled();
    expect(f.invoices.publicInvoice).not.toHaveBeenCalled();
  });

  it('ignores malformed lower-priority entries but falls back on a malformed higher-priority entry', async () => {
    const f = fixture();
    const [terminal, immutable, negative] = publicCacheKeys(token);
    f.entries.set(terminal, JSON.stringify({ ...invoice, status: 'paid' }));
    f.entries.set(immutable, 'broken');
    expect(await f.facade.publicInvoice(token)).toEqual({ ...invoice, status: 'paid' });
    f.entries.delete(terminal);
    f.entries.set(
      immutable,
      JSON.stringify({
        merchantName: invoice.merchantName,
        description: invoice.description,
        amount: invoice.amount,
        currency: invoice.currency,
        expiresAt: invoice.expiresAt,
      }),
    );
    f.entries.set(negative, 'broken');
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.invoices.publicInvoice).not.toHaveBeenCalled();
    f.entries.set(terminal, 'broken');
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.cache.evict).toHaveBeenCalledWith('public-payment-link', terminal);
    expect(f.invoices.publicInvoice).toHaveBeenCalledTimes(1);
  });

  it('evicts malformed or overbroad snapshots and falls back to the full read', async () => {
    for (const raw of [
      'not-json',
      JSON.stringify({ ...invoice, status: 'pending' }),
      JSON.stringify({ ...invoice, status: 'paid', token: 'unexpected' }),
      JSON.stringify({ ...invoice, status: 'paid', amount: '1.5' }),
      JSON.stringify({ ...invoice, status: 'paid', expiresAt: 'invalid' }),
    ]) {
      const f = fixture();
      const key = publicCacheKeys(token)[0];
      f.entries.set(key, raw);
      expect(await f.facade.publicInvoice(token)).toEqual(invoice);
      expect(f.cache.evict).toHaveBeenCalledWith('public-payment-link', key);
      expect(f.invoices.publicInvoice).toHaveBeenCalledWith(token);
    }
    const f = fixture();
    const key = publicCacheKeys(token)[1];
    f.entries.set(key, JSON.stringify(invoice));
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.cache.evict).toHaveBeenCalledWith('public-payment-link', key);
  });

  it('uses negative caching only for valid missing links', async () => {
    const f = fixture();
    await expect(f.facade.publicInvoice('invalid')).rejects.toBeInstanceOf(NotFoundException);
    expect(f.cache.mget).not.toHaveBeenCalled();
    f.invoices.publicInvoice.mockRejectedValueOnce(new NotFoundException());
    await expect(f.facade.publicInvoice(token)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.cache.set).toHaveBeenCalledWith(
      'public-payment-link',
      publicCacheKeys(token)[2],
      '1',
      30,
    );
    await expect(f.facade.publicInvoice(token)).rejects.toBeInstanceOf(NotFoundException);
    expect(f.invoices.publicInvoice).toHaveBeenCalledTimes(1);
  });

  it('does not cache errors and recovers from missing scoped rows', async () => {
    const f = fixture();
    f.invoices.publicInvoice.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(f.facade.publicInvoice(token)).rejects.toThrow('database unavailable');
    expect(f.cache.set).not.toHaveBeenCalled();
    await f.facade.publicInvoice(token);
    f.repository.publicStatus.mockResolvedValueOnce(undefined);
    expect(await f.facade.publicInvoice(token)).toEqual(invoice);
    expect(f.cache.evict).toHaveBeenCalledWith('public-payment-link', publicCacheKeys(token)[1]);
    expect(f.invoices.publicInvoice).toHaveBeenCalledTimes(3);
  });
});
