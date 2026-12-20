// nexxo-fp: 62e0a212
import { Body, Controller, Get, Headers, Param, Post, Req } from '@nestjs/common';

import { ChargeDto } from './dto/charge.dto';
import type { PaymentRequest } from './admission/payment-admission.middleware';
import { PaymentService } from './payment.service';
import type { PaymentView } from './payment.types';

@Controller('public')
export class PaymentController {
  constructor(private readonly payments: PaymentService) {}

  @Post(':token/charge')
  charge(
    @Param('token') token: string,
    @Headers('idempotency-key') key: string | undefined,
    @Body() command: ChargeDto,
    @Req() request: PaymentRequest,
  ): Promise<PaymentView> {
    return this.payments.charge(
      token,
      key,
      command,
      request.paymentReceivedAt,
      request.paymentAdmission,
    );
  }

  @Get(':token/attempts/:reference')
  attempt(
    @Param('token') token: string,
    @Param('reference') reference: string,
  ): Promise<PaymentView> {
    return this.payments.readAttempt(token, reference);
  }
}
