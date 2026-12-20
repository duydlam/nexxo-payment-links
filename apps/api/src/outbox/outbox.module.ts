// nexxo-fp: 5781e389
import { Module } from '@nestjs/common';

import { PaymentModule } from '../payment/payment.module';

import { OutboxRepository } from './outbox.repository';
import { PaymentScan } from './payment-scan.service';
import { PaymentScheduler } from './payment-scheduler.service';

@Module({
  imports: [PaymentModule],
  providers: [OutboxRepository, PaymentScan, PaymentScheduler],
  exports: [PaymentScheduler],
})
export class OutboxModule {}
