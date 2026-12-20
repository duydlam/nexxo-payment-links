// nexxo-fp: ee9376b1
import { Label } from '../label';
import { IsEmail, IsString, Length, MaxLength } from 'class-validator';

export class LoginDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MaxLength(128)
  password!: string;
}

export class RegisterDto extends LoginDto {
  @Length(8, 128)
  override password!: string;

  @Label(100)
  displayName!: string;
}
