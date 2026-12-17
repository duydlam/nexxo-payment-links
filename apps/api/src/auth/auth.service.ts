// nexxo-fp: 635f7a85
import { Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { RequestIdentity } from './auth.types';

@Injectable()
export class AuthService {
  constructor(
    private readonly config: ConfigService,
    private readonly jwtService: JwtService,
  ) {}

  async createDemoToken(): Promise<{ accessToken: string }> {
    const enabled = this.config.get<string>('AUTH_DEMO_ENABLED') === 'true';
    const isProduction = this.config.get<string>('NODE_ENV') === 'production';
    if (!enabled || isProduction) {
      throw new NotFoundException();
    }

    const identity: RequestIdentity = {
      sub: 'demo-user-001',
      email: 'demo@nexxo.local',
      role: 'tester',
    };

    return { accessToken: await this.jwtService.signAsync(identity, { expiresIn: '5m' }) };
  }

  getRequestContext(identity: RequestIdentity): RequestIdentity {
    return identity;
  }
}
