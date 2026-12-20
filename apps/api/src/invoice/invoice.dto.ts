// nexxo-fp: 5387140b
import { Label } from '../label';
import { IsIn, IsString, Matches } from 'class-validator';

export class CreateInvoiceDto {
  @IsString()
  @Matches(/^\d+$/)
  amount!: string;

  @IsIn(['VND', 'USD'])
  currency!: 'VND' | 'USD';

  @Label(255)
  description!: string;
}
