// nexxo-fp: 6367a060
import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const verifyAsync = vi.fn();
  const guard = new JwtAuthGuard({ verifyAsync } as unknown as JwtService);

  function context(authorization?: string): ExecutionContext {
    const request: { headers: { authorization?: string }; user?: unknown } = {
      headers: {},
    };
    if (authorization) request.headers.authorization = authorization;
    return {
      switchToHttp: () => ({ getRequest: () => request }),
      request,
    } as unknown as ExecutionContext;
  }

  beforeEach(() => vi.clearAllMocks());

  it('verifies a bearer token and injects the decoded identity into the request', async () => {
    const identity = { sub: 'demo-user-001', email: 'demo@nexxo.local', role: 'tester' };
    verifyAsync.mockResolvedValue({ ...identity, iat: 1, exp: 301 });
    const executionContext = context('Bearer signed-token');

    await expect(guard.canActivate(executionContext)).resolves.toBe(true);
    expect(executionContext.switchToHttp().getRequest<{ user?: typeof identity }>().user).toEqual(
      identity,
    );
    expect(verifyAsync).toHaveBeenCalledWith('signed-token');
  });

  it('rejects missing and malformed bearer tokens', async () => {
    await expect(guard.canActivate(context())).rejects.toBeInstanceOf(UnauthorizedException);
    await expect(guard.canActivate(context('Basic token'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('rejects invalid tokens', async () => {
    verifyAsync.mockRejectedValue(new Error('invalid'));
    await expect(guard.canActivate(context('Bearer invalid-token'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });
});
