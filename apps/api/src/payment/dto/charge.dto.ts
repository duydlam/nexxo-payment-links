// nexxo-fp: 443d4b8e
import { IsIn } from 'class-validator';

import { PAYMENT_METHOD, PAYMENT_OUTCOME } from '../payment.constants';
import type { PaymentMethod, PaymentOutcome } from '../payment.types';

export class ChargeDto {
  @IsIn(Object.values(PAYMENT_METHOD))
  method!: PaymentMethod;
  @IsIn(Object.values(PAYMENT_OUTCOME))
  outcome!: PaymentOutcome;
}
