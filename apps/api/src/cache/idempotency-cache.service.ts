// nexxo-fp: 203a8647
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CacheService } from './cache.service';
import { cacheSettings } from './cache-settings';
import { parseSnapshot, type Snapshot } from './idempotency.util';

@Injectable()
export class IdempotencyCacheService {
  private readonly ttl: number;
  constructor(
    private readonly cache: CacheService,
    config: ConfigService,
  ) {
    this.ttl = cacheSettings(config).idempotencyTtl;
  }
  async read(
    type: string,
    key: string,
    allowedRejections: readonly string[],
  ): Promise<Snapshot | null> {
    const raw = await this.cache.get(type, key);
    if (raw === null) return null;
    const snapshot = parseSnapshot(raw, allowedRejections);
    if (!snapshot) await this.evict(type, key);
    return snapshot;
  }
  write(type: string, key: string, snapshot: Snapshot) {
    this.cache.set(type, key, JSON.stringify(snapshot), this.ttl);
  }
  evict(type: string, key: string) {
    return this.cache.evict(type, key);
  }
}
