// nexxo-fp: a9a26387
import { Body, Controller, Get, Post, UseGuards } from '@nestjs/common';

import { AuthService } from './auth.service';
import type { AuthResult, RequestIdentity } from './auth.types';
import { CurrentUser } from './current-user.decorator';
import { LoginDto, RegisterDto } from './dto/auth.dto';
import { JwtAuthGuard } from './jwt-auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  register(@Body() input: RegisterDto): Promise<AuthResult> {
    return this.authService.register(input);
  }

  @Post('login')
  login(@Body() input: LoginDto): Promise<AuthResult> {
    return this.authService.login(input);
  }

  @Get('session')
  @UseGuards(JwtAuthGuard)
  session(@CurrentUser() identity: RequestIdentity) {
    return this.authService.session(identity);
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  async logout(@CurrentUser() identity: RequestIdentity): Promise<{ ok: true }> {
    await this.authService.logout(identity);
    return { ok: true };
  }
}
