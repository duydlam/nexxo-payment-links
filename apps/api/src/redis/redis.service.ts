// nexxo-fp: fa0372cf
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

import { redisOptions } from './redis-options';
import { REDIS_MAX_RETRIES_PER_REQUEST } from './redis.constants';

const MERCHANT_SESSION_KEY_PREFIX = 'merchant-session:';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis({
      ...redisOptions(config),
      keyPrefix: config.get<string>('REDIS_KEY_PREFIX') || undefined,
      lazyConnect: true,
      maxRetriesPerRequest: REDIS_MAX_RETRIES_PER_REQUEST,
    });
  }

  async onModuleInit(): Promise<void> {
    await this.client.connect();
    // ioredis can emit a SELECT error but still report a ready connection.
    const db = this.client.options.db;
    if (db) await this.client.select(db);
  }

  async ping(): Promise<void> {
    const response = await this.client.ping();
    if (response !== 'PONG') throw new Error('Redis health check failed');
  }

  async setSession(sessionId: string, merchantId: string, expiresAt: number): Promise<void> {
    await this.client.set(this.sessionKey(sessionId), merchantId, 'EXAT', expiresAt);
  }

  getSession(sessionId: string): Promise<string | null> {
    return this.client.get(this.sessionKey(sessionId));
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.client.del(this.sessionKey(sessionId));
  }

  private sessionKey(sessionId: string): string {
    return `${MERCHANT_SESSION_KEY_PREFIX}${sessionId}`;
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
