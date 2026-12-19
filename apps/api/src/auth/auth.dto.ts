// nexxo-fp: ee9376b1
import { IsEmail, IsString, Length, Matches, MaxLength } from 'class-validator';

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

  @IsString()
  @Length(1, 100)
  @Matches(/\S/)
  displayName!: string;
}
