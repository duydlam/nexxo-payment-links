// nexxo-fp: 4642d296
import { Query, Res, Body, Controller, Get, Headers, Param, Post, UseGuards } from '@nestjs/common';

import type { ServerResponse } from 'node:http';
import { MerchantPage, sendPage } from '../persistence/merchant-page';
import type { RequestIdentity } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { PublicPaymentLinkFacade } from './facades/public-payment-link.facade';
import { InvoiceIdempotencyFacade } from './facades/invoice-idempotency.facade';
import { InvoiceService } from './invoice.service';
import type { Invoice } from './invoice.types';

@Controller()
export class InvoiceController {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly checkout: PublicPaymentLinkFacade,
    private readonly creation: InvoiceIdempotencyFacade,
  ) {}

  @Get('invoices')
  @UseGuards(JwtAuthGuard)
  async list(
    @CurrentUser() user: RequestIdentity,
    @Query() page: MerchantPage,
    @Res({ passthrough: true }) response: ServerResponse,
  ): Promise<Invoice[]> {
    return sendPage(response, await this.invoices.list(user.sub, page.after));
  }

  @Get('invoices/:id')
  @UseGuards(JwtAuthGuard)
  get(@CurrentUser() user: RequestIdentity, @Param('id') id: string): Promise<Invoice> {
    return this.invoices.get(user.sub, id);
  }

  @Post('invoices')
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: RequestIdentity,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateInvoiceDto,
  ): Promise<Invoice> {
    return this.creation.create(user.sub, key, input);
  }

  @Post('invoices/:id/cancel')
  @UseGuards(JwtAuthGuard)
  cancel(@CurrentUser() user: RequestIdentity, @Param('id') id: string): Promise<Invoice> {
    return this.invoices.cancel(user.sub, id);
  }

  @Get('public/:token')
  publicInvoice(@Param('token') token: string) {
    return this.checkout.publicInvoice(token);
  }
}
