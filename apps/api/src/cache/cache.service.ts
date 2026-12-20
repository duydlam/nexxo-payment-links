// nexxo-fp: 65c3963b
import { Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { redisOptions } from '../redis/redis-options';
import { cacheSettings } from './cache-settings';

type CacheFailure = 'unavailable' | 'timeout' | 'command_failed';
const CONNECT_WAIT_MS = 1_000;

class CacheError extends Error {
  constructor(readonly reason: CacheFailure) {
    super('Cache operation failed');
  }
}

@Injectable()
export class CacheService implements OnModuleDestroy {
  private readonly logger = new Logger(CacheService.name);
  private readonly client: Redis;
  private databaseReady = false;
  private connectionGeneration = 0;
  private validation?: Promise<void>;
  readonly timeoutMs: number;

  constructor(config: ConfigService) {
    this.timeoutMs = cacheSettings(config).timeoutMs;
    const options = redisOptions(config);
    this.client = new Redis({
      ...options,
      keyPrefix: config.get<string>('REDIS_KEY_PREFIX') || undefined,
      enableOfflineQueue: false,
      maxRetriesPerRequest: 0,
      autoResendUnfulfilledCommands: false,
      commandTimeout: this.timeoutMs,
    });
    // Redis errors can include connection details. Operations log fixed reasons only.
    this.client.on('error', () => undefined);
    this.client.on('ready', () => {
      const generation = ++this.connectionGeneration;
      this.validation = this.validateDatabase(options.db, generation);
    });
    this.client.on('close', () => {
      this.databaseReady = false;
      this.connectionGeneration++;
    });
  }

  async get(type: string, key: string): Promise<string | null> {
    const started = Date.now();
    try {
      const value = await this.run(() => this.client.get(key));
      this.log(type, 'get', started, value === null ? 'miss' : 'hit');
      return value;
    } catch (error) {
      this.log(type, 'get', started, 'fallback', this.reason(error));
      return null;
    }
  }

  async mget(type: string, keys: string[]): Promise<(string | null)[]> {
    if (keys.length === 0) return [];
    const started = Date.now();
    try {
      const values = await this.run(() => this.client.mget(...keys));
      this.log(type, 'mget', started, values.some((value) => value !== null) ? 'hit' : 'miss');
      return values;
    } catch (error) {
      this.log(type, 'mget', started, 'fallback', this.reason(error));
      return keys.map(() => null);
    }
  }

  set(type: string, key: string, value: string, ttlSeconds: number): void {
    const started = Date.now();
    void this.run(() => this.client.set(key, value, 'EX', ttlSeconds, 'NX')).then(
      (result) => this.log(type, 'set', started, result === null ? 'skipped' : 'stored'),
      (error) => this.log(type, 'set', started, 'fallback', this.reason(error)),
    );
  }

  async evict(type: string, key: string): Promise<void> {
    const started = Date.now();
    try {
      await this.run(() => this.client.del(key));
      this.log(type, 'evict', started, 'eviction', 'invalid_snapshot');
    } catch (error) {
      this.log(type, 'evict', started, 'fallback', this.reason(error));
    }
  }

  // Mutations that require cleanup must fail if Redis cannot confirm removal.
  async purge(keys: string[]): Promise<void> {
    if (keys.length === 0) return;
    const started = Date.now();
    try {
      await this.waitForInitialConnection();
      await this.validation;
      await this.run(() => this.client.del(...keys));
      const remaining = await this.run(() => this.client.exists(...keys));
      if (remaining !== 0) throw new Error('Cache cleanup failed');
      this.log('cleanup', 'purge', started, 'eviction');
      return;
    } catch (error) {
      this.log('cleanup', 'purge', started, 'fallback', this.reason(error));
    }
    // Do not attach the Redis error as a cause because it may contain credentials.
    throw new Error('Cache cleanup failed');
  }

  onModuleDestroy(): void {
    this.databaseReady = false;
    this.connectionGeneration++;
    this.client.disconnect();
  }

  private async validateDatabase(db: number, generation: number): Promise<void> {
    try {
      // A connection can report ready even when its initial SELECT failed.
      await this.client.select(db);
      if (generation === this.connectionGeneration && this.client.status === 'ready')
        this.databaseReady = true;
    } catch {
      if (generation === this.connectionGeneration && this.client.status === 'ready')
        this.client.disconnect(true);
    }
  }

  private async waitForInitialConnection(): Promise<void> {
    if (this.client.status === 'ready') return;
    if (!['connecting', 'connect'].includes(this.client.status))
      throw new CacheError('unavailable');
    await new Promise<void>((resolve, reject) => {
      const finish = (error?: CacheError) => {
        clearTimeout(timer);
        this.client.removeListener('ready', ready);
        this.client.removeListener('close', closed);
        this.client.removeListener('end', closed);
        if (error) reject(error);
        else resolve();
      };
      const ready = () => finish();
      const closed = () => finish(new CacheError('unavailable'));
      const timer = setTimeout(() => finish(new CacheError('timeout')), CONNECT_WAIT_MS);
      this.client.once('ready', ready);
      this.client.once('close', closed);
      this.client.once('end', closed);
    });
  }

  private async run<T>(command: () => Promise<T>): Promise<T> {
    if (this.client.status !== 'ready' || !this.databaseReady) throw new CacheError('unavailable');
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      return await Promise.race([
        command(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new CacheError('timeout')), this.timeoutMs);
        }),
      ]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  private reason(error: unknown): CacheFailure {
    if (error instanceof CacheError) return error.reason;
    // ioredis can time out before the local timer fires.
    if (error instanceof Error && error.message === 'Command timed out') return 'timeout';
    return 'command_failed';
  }

  private log(
    type: string,
    operation: string,
    started: number,
    event: 'hit' | 'miss' | 'fallback' | 'eviction' | 'stored' | 'skipped',
    reason?: CacheFailure | 'invalid_snapshot',
  ): void {
    const entry = {
      event,
      cacheType: CACHE_TYPES.has(type) ? type : 'other',
      operation,
      latencyMs: Date.now() - started,
      ...(reason ? { reason } : {}),
    };
    if (event === 'fallback' || reason === 'invalid_snapshot') this.logger.warn(entry);
    else this.logger.debug(entry);
  }
}

// Only fixed, known labels may be included in logs.
const CACHE_TYPES = new Set([
  'public-payment-link',
  'invoice-idempotency',
  'payment-idempotency',
  'cleanup',
]);
