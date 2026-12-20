// nexxo-fp: 1dad022c
import { Injectable } from '@nestjs/common';

import { PaymentSettlementService } from '../settlement/payment-settlement.service';
import type { PaymentJob } from '../payment.types';

import type { PaymentJobStrategy } from './payment-job.strategy';

@Injectable()
export class PaymentTimeoutStrategy implements PaymentJobStrategy {
  constructor(private readonly settlement: PaymentSettlementService) {}

  execute(job: PaymentJob): Promise<void> {
    // A previously committed receipt may win the race against this timeout.
    return this.settlement.settleWorker(job);
  }
}
