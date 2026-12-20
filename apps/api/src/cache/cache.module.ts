// nexxo-fp: b18b72b6
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';

import { CacheService } from './cache.service';
import { IdempotencyCacheService } from './idempotency-cache.service';

@Module({
  imports: [ConfigModule],
  providers: [CacheService, IdempotencyCacheService],
  exports: [CacheService, IdempotencyCacheService],
})
export class CacheModule {}
