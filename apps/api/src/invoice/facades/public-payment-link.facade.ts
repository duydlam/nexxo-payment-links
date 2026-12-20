// nexxo-fp: 054bb2da
import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';

import { PaymentService } from '../../payment/payment.service';
import {
  PublicPaymentLinkCacheService,
  type PublicPaymentLink,
} from '../cache/public-payment-link-cache.service';
import { INVOICE_STATUS } from '../invoice.constants';
import { InvoiceRepository } from '../invoice.repository';
import { InvoiceService } from '../invoice.service';
import { isPublicToken, publicLinkNotFound } from '../public-token.util';

@Injectable()
export class PublicPaymentLinkFacade {
  constructor(
    private readonly db: DataSource,
    private readonly invoices: InvoiceService,
    private readonly repository: InvoiceRepository,
    private readonly payments: PaymentService,
    private readonly cache: PublicPaymentLinkCacheService,
  ) {}

  async publicInvoice(token: string): Promise<PublicPaymentLink> {
    if (!isPublicToken(token)) throw publicLinkNotFound();

    const cached = await this.cache.read(token);
    if (cached.kind === 'terminal') return cached.invoice;
    if (cached.kind === 'negative') throw publicLinkNotFound();

    if (cached.kind === 'immutable') {
      const id = await this.repository.publicId(this.db.manager, token);
      if (id) {
        await this.payments.refresh(id);
        const status = await this.repository.publicStatus(this.db.manager, token, id);
        if (status) {
          const invoice = { ...cached.snapshot, status };
          if (status !== INVOICE_STATUS.UNPAID && status !== INVOICE_STATUS.PENDING)
            this.cache.remember(token, invoice);
          return invoice;
        }
      }
      await this.cache.evictImmutable(token);
    }

    try {
      const invoice = await this.invoices.publicInvoice(token);
      this.cache.remember(token, invoice);
      return invoice;
    } catch (error) {
      if (error instanceof NotFoundException) this.cache.rememberMissing(token);
      throw error;
    }
  }
}
