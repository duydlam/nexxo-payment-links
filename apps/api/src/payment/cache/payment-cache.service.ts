// nexxo-fp: 0ffac8b8
import { Injectable } from '@nestjs/common';

import { IdempotencyCacheService } from '../../cache/idempotency-cache.service';
import { paymentCacheKey, requestHash, type Snapshot } from '../../cache/idempotency.util';
import { INVOICE_STATUS } from '../../invoice/invoice.constants';

const TYPE = 'payment-idempotency';
const REJECTIONS = [
  INVOICE_STATUS.PENDING,
  INVOICE_STATUS.PAID,
  INVOICE_STATUS.CANCELLED,
  INVOICE_STATUS.EXPIRED,
] as const;

@Injectable()
export class PaymentCacheService {
  constructor(private readonly cache: IdempotencyCacheService) {}

  read(key: string): Promise<Snapshot | null> {
    return this.cache.read(TYPE, this.key(key), REJECTIONS);
  }

  write(key: string, snapshot: Snapshot): void {
    this.cache.write(TYPE, this.key(key), snapshot);
  }

  evict(key: string): Promise<void> {
    return this.cache.evict(TYPE, this.key(key));
  }

  private key(key: string): string {
    return paymentCacheKey(requestHash('payment', key));
  }
}
