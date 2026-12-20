// nexxo-fp: 4642d296
import { Body, Controller, Get, Headers, Param, Post, UseGuards } from '@nestjs/common';

import type { RequestIdentity } from '../auth/auth.types';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';

import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { InvoiceService } from './invoice.service';
import type { Invoice } from './invoice.types';

@Controller()
export class InvoiceController {
  constructor(private readonly invoices: InvoiceService) {}

  @Get('invoices')
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() user: RequestIdentity): Promise<Invoice[]> {
    return this.invoices.list(user.sub);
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
    return this.invoices.create(user.sub, key, input);
  }

  @Post('invoices/:id/cancel')
  @UseGuards(JwtAuthGuard)
  cancel(@CurrentUser() user: RequestIdentity, @Param('id') id: string): Promise<Invoice> {
    return this.invoices.cancel(user.sub, id);
  }

  @Get('public/:token')
  publicInvoice(@Param('token') token: string) {
    return this.invoices.publicInvoice(token);
  }
}
