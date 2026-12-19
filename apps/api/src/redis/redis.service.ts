// nexxo-fp: fa0372cf
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';
import { redisDatabase } from '../shared';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly client: Redis;

  constructor(config: ConfigService) {
    this.client = new Redis({
      host: config.get<string>('REDIS_HOST', 'localhost'),
      port: Number(config.get<string>('REDIS_PORT', '6379')),
      username: config.get<string>('REDIS_USERNAME') || undefined,
      password: config.get<string>('REDIS_PASSWORD') || undefined,
      keyPrefix: config.get<string>('REDIS_KEY_PREFIX') || undefined,
      db: redisDatabase(),
      lazyConnect: true,
      maxRetriesPerRequest: 1,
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
    await this.client.set('merchant-session:' + sessionId, merchantId, 'EXAT', expiresAt);
  }

  getSession(sessionId: string): Promise<string | null> {
    return this.client.get('merchant-session:' + sessionId);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.client.del('merchant-session:' + sessionId);
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit();
  }
}
