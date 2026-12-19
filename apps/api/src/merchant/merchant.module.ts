// nexxo-fp: c38557a3
import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { PaymentModule } from '../payment/payment.module';
import { MerchantController } from './merchant.controller';
import { MerchantService } from './merchant.service';

@Module({
  imports: [AuthModule, PaymentModule],
  controllers: [MerchantController],
  providers: [MerchantService],
})
export class MerchantModule {}
