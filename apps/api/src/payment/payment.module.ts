// nexxo-fp: 3ba44721
import { Module } from '@nestjs/common';
import { MockProviderService } from './mock-provider.service';
import { PaymentController } from './payment.controller';
import { PaymentAdmissionPool } from './payment-admission-pool';
import { PaymentService } from './payment.service';

@Module({
  controllers: [PaymentController],
  providers: [PaymentService, MockProviderService, PaymentAdmissionPool],
  exports: [PaymentService],
})
export class PaymentModule {}
