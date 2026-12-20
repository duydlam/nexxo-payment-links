// nexxo-fp: a37e109a
import { IsIn, IsString, Matches } from 'class-validator';

import { Label } from '../../label';
import { CURRENCY, MAX_DESCRIPTION_LENGTH } from '../invoice.constants';

export class CreateInvoiceDto {
  @IsString()
  @Matches(/^\d+$/)
  amount!: string;

  @IsIn(Object.values(CURRENCY))
  currency!: (typeof CURRENCY)[keyof typeof CURRENCY];

  @Label(MAX_DESCRIPTION_LENGTH)
  description!: string;
}
