// nexxo-fp: f75cef5d
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

import { Label } from '../../label';
import {
  MAX_EMAIL_LENGTH,
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
  MAX_DISPLAY_NAME_LENGTH,
} from '../auth.constants';

export class LoginDto {
  @IsEmail()
  @MaxLength(MAX_EMAIL_LENGTH)
  email!: string;

  @IsString()
  @MaxLength(MAX_PASSWORD_LENGTH)
  password!: string;
}

export class RegisterDto extends LoginDto {
  @Length(MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH)
  override password!: string;

  @Label(MAX_DISPLAY_NAME_LENGTH)
  displayName!: string;
}
