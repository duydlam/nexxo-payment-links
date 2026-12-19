// nexxo-fp: 3a30c5ff
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RedisService } from '../redis/redis.service';
import type { RequestIdentity } from './auth.types';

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
    const [scheme, token, extra] = request.headers.authorization?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token || extra) {
      throw new UnauthorizedException('Bearer token is required');
    }

    let claims: RequestIdentity;
    try {
      claims = await this.jwtService.verifyAsync<RequestIdentity>(token);
      if (
        typeof claims.sub !== 'string' ||
        !claims.sub ||
        typeof claims.sid !== 'string' ||
        !claims.sid
      ) {
        throw new Error('Invalid identity');
      }
    } catch {
      throw new UnauthorizedException('Bearer token is invalid');
    }

    if ((await this.redis.getSession(claims.sid)) !== claims.sub) {
      throw new UnauthorizedException('Session revoked');
    }
    request.user = { sub: claims.sub, sid: claims.sid };
    return true;
  }
}
