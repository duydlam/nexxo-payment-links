// nexxo-fp: 93c78de0
import { Injectable } from '@nestjs/common';
import { IdempotencyCacheService } from '../../cache/idempotency-cache.service';
import { invoiceCacheKey, requestHash } from '../../cache/idempotency.util';

const TYPE = 'invoice-idempotency';

@Injectable()
export class InvoiceIdempotencyCacheService {
  constructor(private readonly snapshots: IdempotencyCacheService) {}
  key(merchantId: string, key: string) {
    return invoiceCacheKey(merchantId, requestHash('invoice:' + merchantId, key));
  }
  // Invoice validation and payload mismatch never create a durable rejection.
  read(key: string) {
    return this.snapshots.read(TYPE, key, []);
  }
  write(key: string, payloadHash: string, resultId: string) {
    this.snapshots.write(TYPE, key, { payloadHash, resultId, rejection: null });
  }
  evict(key: string) {
    return this.snapshots.evict(TYPE, key);
  }
}
