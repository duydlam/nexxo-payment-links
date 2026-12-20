// nexxo-fp: 472d174b
import { Injectable } from '@nestjs/common';

import { OUTBOX_KIND } from '../../outbox/outbox.constants';

import { MockProviderResultStrategy } from './mock-provider-result.strategy';
import type { PaymentJobStrategy } from './payment-job.strategy';
import { PaymentTimeoutStrategy } from './payment-timeout.strategy';

@Injectable()
export class PaymentJobStrategyFactory {
  constructor(
    private readonly providerResult: MockProviderResultStrategy,
    private readonly timeout: PaymentTimeoutStrategy,
  ) {}

  getStrategy(kind: string): PaymentJobStrategy {
    switch (kind) {
      case OUTBOX_KIND.MOCK_PROVIDER_RESULT:
        return this.providerResult;
      case OUTBOX_KIND.PAYMENT_TIMEOUT:
        return this.timeout;
      default:
        throw new Error('Unsupported payment job kind');
    }
  }
}
