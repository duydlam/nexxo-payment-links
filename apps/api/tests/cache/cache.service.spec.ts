// nexxo-fp: cd860611
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CacheService } from '../../src/cache/cache.service';

vi.mock('ioredis', async () => {
  const { EventEmitter } = await import('node:events');
  class FakeRedis extends EventEmitter {
    status = 'connecting';
    get = vi.fn(async (): Promise<string | null> => null);
    mget = vi.fn(async (...keys: string[]): Promise<(string | null)[]> => keys.map(() => null));
    set = vi.fn(async (): Promise<string | null> => 'OK');
    del = vi.fn(async (): Promise<number> => 1);
    exists = vi.fn(async (): Promise<number> => 0);
    select = vi.fn(async (): Promise<string> => 'OK');
    disconnect = vi.fn();
    constructor(readonly options: Record<string, unknown>) {
      super();
    }
  }
  return { default: FakeRedis };
});

interface TestClient {
  status: string;
  options: Record<string, unknown>;
  get: ReturnType<typeof vi.fn>;
  mget: ReturnType<typeof vi.fn>;
  set: ReturnType<typeof vi.fn>;
  del: ReturnType<typeof vi.fn>;
  exists: ReturnType<typeof vi.fn>;
  select: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
  emit(event: string): boolean;
  listenerCount(event: string): number;
}

describe('CacheService', () => {
  let cache: CacheService;
  let client: TestClient;
  let warn: ReturnType<typeof vi.spyOn>;
  let debug: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    debug = vi.spyOn(Logger.prototype, 'debug').mockImplementation(() => undefined);
    cache = new CacheService(
      new ConfigService({
        REDIS_HOST: 'cache.test',
        REDIS_PORT: '6380',
        REDIS_DB: '4',
        REDIS_KEY_PREFIX: 'test:',
        REDIS_CACHE_TIMEOUT_MS: '50',
      }),
    );
    client = Reflect.get(cache, 'client') as TestClient;
  });

  afterEach(() => {
    cache.onModuleDestroy();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  async function ready() {
    client.status = 'ready';
    client.emit('ready');
    await Promise.resolve();
  }

  it('uses a dedicated connection without offline queue or command replay', async () => {
    expect(client.options).toMatchObject({
      host: 'cache.test',
      port: 6380,
      db: 4,
      keyPrefix: 'test:',
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false,
      commandTimeout: 50,
    });
    await ready();
    expect(client.select).toHaveBeenCalledWith(4);
  });

  it('fails open without issuing commands until the database is verified', async () => {
    expect(await cache.get('public-payment-link', 'secret-key')).toBeNull();
    expect(await cache.mget('public-payment-link', ['a', 'b'])).toEqual([null, null]);
    cache.set('public-payment-link', 'secret-key', 'secret-value', 60);
    await Promise.resolve();
    expect(client.get).not.toHaveBeenCalled();
    expect(client.mget).not.toHaveBeenCalled();
    expect(client.set).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ reason: 'unavailable' }));
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });

  it('logs hits and misses without exposing keys or values', async () => {
    await ready();
    client.get.mockResolvedValueOnce('secret-value').mockResolvedValueOnce(null);
    client.mget.mockResolvedValueOnce([null, 'secret-value']);
    expect(await cache.get('public-payment-link', 'secret-key')).toBe('secret-value');
    expect(await cache.get('public-payment-link', 'secret-key')).toBeNull();
    expect(await cache.mget('public-payment-link', ['a', 'b'])).toEqual([null, 'secret-value']);
    expect(await cache.mget('public-payment-link', [])).toEqual([]);
    expect(debug).toHaveBeenCalledWith(expect.objectContaining({ event: 'hit', operation: 'get' }));
    expect(debug).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'miss', operation: 'get' }),
    );
    expect(JSON.stringify(debug.mock.calls)).not.toContain('secret');
  });

  it('times out a detached write once without replaying it or logging its value', async () => {
    vi.useFakeTimers();
    await ready();
    client.set.mockImplementationOnce(() => new Promise(() => undefined));
    expect(cache.set('payment-idempotency', 'secret-key', 'secret-value', 60)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(50);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ operation: 'set', reason: 'timeout', latencyMs: 50 }),
    );
    await vi.advanceTimersByTimeAsync(500);
    expect(client.set).toHaveBeenCalledOnce();
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });
  it('bounds slow reads and hides command errors', async () => {
    vi.useFakeTimers();
    await ready();
    client.mget.mockImplementation(() => new Promise(() => undefined));
    const result = cache.mget('public-payment-link', ['a', 'b']);
    await vi.advanceTimersByTimeAsync(50);
    expect(await result).toEqual([null, null]);
    expect(warn).toHaveBeenCalledWith(expect.objectContaining({ reason: 'timeout' }));
    client.get.mockRejectedValueOnce(new Error('secret-error'));
    expect(await cache.get('secret-type', 'secret-key')).toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ cacheType: 'other', reason: 'command_failed' }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });

  it('writes with fixed expiry and NX, catches asynchronous failures, and warns on eviction', async () => {
    await ready();
    client.set.mockRejectedValueOnce(new Error('secret-error'));
    expect(cache.set('invoice-idempotency', 'secret-key', 'secret-value', 60)).toBeUndefined();
    await vi.waitFor(() => expect(warn).toHaveBeenCalled());
    expect(client.set).toHaveBeenCalledWith('secret-key', 'secret-value', 'EX', 60, 'NX');
    await cache.evict('invoice-idempotency', 'secret-key');
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'eviction', reason: 'invalid_snapshot' }),
    );
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });

  it('waits for initial selection before strict cleanup and verifies deletion', async () => {
    const result = cache.purge(['a', 'b']);
    await ready();
    await expect(result).resolves.toBeUndefined();
    expect(client.del).toHaveBeenCalledWith('a', 'b');
    expect(client.exists).toHaveBeenCalledWith('a', 'b');
    client.exists.mockResolvedValueOnce(1);
    await expect(cache.purge(['a'])).rejects.toThrow('Cache cleanup failed');
    client.del.mockRejectedValueOnce(new Error('secret-error'));
    await expect(cache.purge(['a'])).rejects.toThrow('Cache cleanup failed');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret');
  });

  it('does not use a failed or stale database selection after reconnect', async () => {
    client.select.mockRejectedValueOnce(new Error('secret-error'));
    await ready();
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(await cache.get('public-payment-link', 'a')).toBeNull();
    expect(client.get).not.toHaveBeenCalled();
    client.status = 'connecting';
    client.emit('close');
    await ready();
    await cache.get('public-payment-link', 'a');
    expect(client.get).toHaveBeenCalledWith('a');
    expect(client.select).toHaveBeenCalledTimes(2);
  });

  it('rejects cleanup when the connection closes during startup', async () => {
    const result = cache.purge(['a']);
    client.status = 'end';
    client.emit('close');
    await expect(result).rejects.toThrow('Cache cleanup failed');
    expect(client.listenerCount('ready')).toBe(1);
  });
});
