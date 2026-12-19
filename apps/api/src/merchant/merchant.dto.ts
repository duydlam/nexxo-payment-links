// nexxo-fp: 4c122420
import { IsIn, IsString, Matches, MaxLength } from 'class-validator';

export class CreateInvoiceDto {
  @IsString()
  @Matches(/^\d+$/)
  amount!: string;

  @IsIn(['VND', 'USD'])
  currency!: 'VND' | 'USD';

  @IsString()
  @MaxLength(255)
  @Matches(/\S/)
  description!: string;
}
