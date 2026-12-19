// nexxo-fp: ca955ff0
import { Body, Controller, Get, Headers, Param, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from '../auth/current-user.decorator';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import type { RequestIdentity } from '../auth/auth.types';
import { CreateInvoiceDto } from './merchant.dto';
import { MerchantService } from './merchant.service';
import type { Invoice, Reconciliation } from './merchant.types';

@Controller()
export class MerchantController {
  constructor(private readonly merchant: MerchantService) {}

  @Get('invoices')
  @UseGuards(JwtAuthGuard)
  list(@CurrentUser() user: RequestIdentity): Promise<Invoice[]> {
    return this.merchant.list(user.sub);
  }

  @Get('invoices/:id')
  @UseGuards(JwtAuthGuard)
  get(@CurrentUser() user: RequestIdentity, @Param('id') id: string): Promise<Invoice> {
    return this.merchant.get(user.sub, id);
  }

  @Post('invoices')
  @UseGuards(JwtAuthGuard)
  create(
    @CurrentUser() user: RequestIdentity,
    @Headers('idempotency-key') key: string | undefined,
    @Body() input: CreateInvoiceDto,
  ): Promise<Invoice> {
    return this.merchant.create(user.sub, key, input);
  }

  @Post('invoices/:id/cancel')
  @UseGuards(JwtAuthGuard)
  cancel(@CurrentUser() user: RequestIdentity, @Param('id') id: string): Promise<Invoice> {
    return this.merchant.cancel(user.sub, id);
  }

  @Get('public/:token')
  publicInvoice(@Param('token') token: string) {
    return this.merchant.publicInvoice(token);
  }

  @Get('reconciliations')
  @UseGuards(JwtAuthGuard)
  reconciliations(@CurrentUser() user: RequestIdentity): Promise<Reconciliation[]> {
    return this.merchant.reconciliations(user.sub);
  }
}
