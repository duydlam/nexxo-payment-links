// nexxo-fp: 3a30c5ff
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

import { RedisService } from '../redis/redis.service';

import { AUTH_MESSAGES } from './auth.constants';
import { isRequestIdentity, type RequestIdentity } from './auth.types';

const BEARER_TOKEN_PATTERN = /^Bearer +([^\s,]+)$/i;

interface AuthenticatedRequest {
  headers: { authorization?: string };
  user?: RequestIdentity;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly redis: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const token = BEARER_TOKEN_PATTERN.exec(request.headers.authorization ?? '')?.[1];
    if (!token) {
      throw new UnauthorizedException(AUTH_MESSAGES.bearerRequired);
    }

    let claims: RequestIdentity;
    try {
      const verified = await this.jwtService.verifyAsync<object>(token);
      if (!isRequestIdentity(verified)) throw new Error('Invalid identity');
      claims = verified;
    } catch {
      throw new UnauthorizedException(AUTH_MESSAGES.bearerInvalid);
    }

    let merchantId: string | null;
    try {
      merchantId = await this.redis.getSession(claims.sid);
    } catch {
      throw new ServiceUnavailableException(AUTH_MESSAGES.sessionStoreUnavailable);
    }
    if (merchantId !== claims.sub) {
      throw new UnauthorizedException(AUTH_MESSAGES.sessionRevoked);
    }
    request.user = { sub: claims.sub, sid: claims.sid };
    return true;
  }
}
