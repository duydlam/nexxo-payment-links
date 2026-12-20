// nexxo-fp: 94c7542e
import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthModule } from '../auth/auth.module';
import { PaymentModule } from '../payment/payment.module';

import { InvoiceCancellationService } from './invoice-cancellation.service';
import { InvoiceController } from './invoice.controller';
import { InvoiceEntity } from './invoice.entity';
import { InvoiceRepository } from './invoice.repository';
import { InvoiceService } from './invoice.service';

@Module({
  imports: [AuthModule, PaymentModule, TypeOrmModule.forFeature([InvoiceEntity])],
  controllers: [InvoiceController],
  providers: [InvoiceRepository, InvoiceCancellationService, InvoiceService],
})
export class InvoiceModule {}
