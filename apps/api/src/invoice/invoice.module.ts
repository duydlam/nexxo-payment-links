// nexxo-fp: 94c7542e
import { CacheModule } from '../cache/cache.module';
import { PublicPaymentLinkFacade } from './facades/public-payment-link.facade';
import { InvoiceIdempotencyFacade } from './facades/invoice-idempotency.facade';
import { PublicPaymentLinkCacheService } from './cache/public-payment-link-cache.service';
import { InvoiceIdempotencyCacheService } from './cache/invoice-idempotency-cache.service';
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
  imports: [CacheModule, AuthModule, PaymentModule, TypeOrmModule.forFeature([InvoiceEntity])],
  controllers: [InvoiceController],
  providers: [
    PublicPaymentLinkFacade,
    InvoiceIdempotencyFacade,
    PublicPaymentLinkCacheService,
    InvoiceIdempotencyCacheService,
    InvoiceRepository,
    InvoiceCancellationService,
    InvoiceService,
  ],
})
export class InvoiceModule {}
