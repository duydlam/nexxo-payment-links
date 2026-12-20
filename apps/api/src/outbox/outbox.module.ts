// nexxo-fp: 5781e389
import { Module } from '@nestjs/common';
import { PaymentModule } from '../payment/payment.module';
import { PaymentScan } from '../scan';
import { OutboxRepository } from './outbox.repository';
import { PaymentScheduler } from './scheduler';
@Module({
  imports: [PaymentModule],
  providers: [OutboxRepository, PaymentScan, PaymentScheduler],
  exports: [PaymentScheduler],
})
export class OutboxModule {}
