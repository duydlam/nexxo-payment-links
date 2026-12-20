// nexxo-fp: 62e0a212
import { Body, Controller, Get, Headers, Param, Post, Req } from '@nestjs/common';
import { IsIn } from 'class-validator';
import { PaymentService } from './payment.service';
import type { PaymentMethod, PaymentOutcome, PaymentView } from './payment.types';

class ChargeDto {
  @IsIn(['card', 'bank', 'qr', 'wallet'])
  method!: PaymentMethod;

  @IsIn(['success', 'fail'])
  outcome!: PaymentOutcome;
}

interface ChargeRequest {
  paymentReceivedAt?: Date;
}

@Controller('public')
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Post(':token/charge')
  charge(
    @Param('token') token: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() command: ChargeDto,
    @Req() request: ChargeRequest,
  ): Promise<PaymentView> {
    return this.payments.charge(token, key, command, request.paymentReceivedAt);
  }

  @Get(':token/attempts/:reference')
  attempt(
    @Param('token') token: string,
    @Param('reference') reference: string,
  ): Promise<PaymentView> {
    return this.payments.readAttempt(token, reference);
  }
}
