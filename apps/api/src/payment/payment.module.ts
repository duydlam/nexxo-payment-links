// nexxo-fp: 3ba44721
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { paymentEntities } from './entities';
import { MockProviderService } from './provider/mock-provider.service';
import { PaymentAdmissionPool } from './admission/payment-admission-pool';
import { PaymentAdmissionService } from './admission/payment-admission.service';
import { PaymentSettlementService } from './settlement/payment-settlement.service';
import { PaymentController } from './payment.controller';
import { PaymentRepository } from './payment.repository';
import { PaymentService } from './payment.service';
import { MockProviderResultStrategy } from './strategy/mock-provider-result.strategy';
import { PaymentTimeoutStrategy } from './strategy/payment-timeout.strategy';
import { PaymentJobStrategyFactory } from './strategy/payment-job-strategy.factory';

@Module({
  imports: [TypeOrmModule.forFeature([...paymentEntities])],
  controllers: [PaymentController],
  providers: [
    PaymentService,
    PaymentAdmissionService,
    PaymentSettlementService,
    PaymentRepository,
    MockProviderResultStrategy,
    PaymentTimeoutStrategy,
    PaymentJobStrategyFactory,
    MockProviderService,
    PaymentAdmissionPool,
  ],
  exports: [PaymentService],
})
export class PaymentModule {}
