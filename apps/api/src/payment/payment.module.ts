// nexxo-fp: 3ba44721
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { paymentEntities } from './entities';
import { MockProviderService } from './mock-provider.service';
import { PaymentAdmissionService } from './payment-admission.service';
import { PaymentSettlementService } from './payment-settlement.service';
import { PaymentRepository } from './payment.repository';
import { ProviderDeliveryService } from './provider-delivery.service';
import { PaymentController } from './payment.controller';
import { PaymentAdmissionPool } from './payment-admission-pool';
import { PaymentService } from './payment.service';

@Module({
  imports: [TypeOrmModule.forFeature([...paymentEntities])],
  controllers: [PaymentController],
  providers: [
    PaymentService,
    PaymentAdmissionService,
    PaymentSettlementService,
    PaymentRepository,
    ProviderDeliveryService,
    MockProviderService,
    PaymentAdmissionPool,
  ],
  exports: [PaymentService],
})
export class PaymentModule {}
