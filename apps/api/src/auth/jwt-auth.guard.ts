// nexxo-fp: 3a30c5ff
import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { RequestIdentity } from './auth.types';

interface AuthenticatedRequest {
  headers: { authorization?: string };
  user?: RequestIdentity;
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly jwtService: JwtService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];

    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Bearer token is required');
    }

    try {
      const claims = await this.jwtService.verifyAsync<RequestIdentity>(token);
      if (!claims.sub || !claims.email || !claims.role) {
        throw new UnauthorizedException('Token identity is invalid');
      }
      request.user = { sub: claims.sub, email: claims.email, role: claims.role };
      return true;
    } catch {
      throw new UnauthorizedException('Bearer token is invalid');
    }
  }
}
