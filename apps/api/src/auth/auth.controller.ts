// nexxo-fp: a9a26387
import { Controller, Get, Post, UseGuards } from '@nestjs/common';
import { CurrentUser } from './current-user.decorator';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './jwt-auth.guard';
import type { RequestIdentity } from './auth.types';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('demo-token')
  createDemoToken(): Promise<{ accessToken: string }> {
    return this.authService.createDemoToken();
  }

  @Get('context')
  @UseGuards(JwtAuthGuard)
  getContext(@CurrentUser() identity: RequestIdentity): RequestIdentity {
    return this.authService.getRequestContext(identity);
  }
}
