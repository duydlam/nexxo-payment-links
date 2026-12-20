// nexxo-fp: a247c031
import {
  type ExecutionContext,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisService } from '../../src/redis/redis.service';
import { JwtAuthGuard } from '../../src/auth/jwt-auth.guard';

describe('JwtAuthGuard', () => {
  const verifyAsync = vi.fn();
  const getSession = vi.fn();
  const guard = new JwtAuthGuard(
    { verifyAsync } as unknown as JwtService,
    { getSession } as unknown as RedisService,
  );

  function context(authorization?: string): ExecutionContext {
    const request: { headers: { authorization?: string }; user?: unknown } = { headers: {} };
    if (authorization) request.headers.authorization = authorization;
    return { switchToHttp: () => ({ getRequest: () => request }) } as unknown as ExecutionContext;
  }

  beforeEach(() => vi.resetAllMocks());

  it('requires a verified merchant identity and an independent session', async () => {
    verifyAsync.mockResolvedValue({ sub: 'merchant-1', sid: 'session-1', exp: 123 });
    getSession.mockResolvedValue('merchant-1');
    const execution = context('Bearer signed-token');
    await expect(guard.canActivate(execution)).resolves.toBe(true);
    expect(execution.switchToHttp().getRequest<{ user: unknown }>().user).toEqual({
      sub: 'merchant-1',
      sid: 'session-1',
    });
    expect(getSession).toHaveBeenCalledWith('session-1');
  });

  it.each([undefined, 'Basic token', 'Bearer token extra', 'Bearer token  extra', 'Bearer'])(
    'rejects malformed authorization %s',
    async (header) => {
      await expect(guard.canActivate(context(header))).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      expect(verifyAsync).not.toHaveBeenCalled();
    },
  );

  it('distinguishes a session store outage from revocation', async () => {
    verifyAsync.mockResolvedValue({ sub: 'merchant-1', sid: 'session-1' });
    getSession.mockRejectedValue(new Error('unavailable'));
    const execution = context('bearer  signed-token');
    await expect(guard.canActivate(execution)).rejects.toBeInstanceOf(ServiceUnavailableException);
    expect(execution.switchToHttp().getRequest().user).toBeUndefined();
  });

  it('rejects invalid, demo and revoked tokens', async () => {
    verifyAsync.mockRejectedValueOnce(new Error('expired'));
    await expect(guard.canActivate(context('Bearer expired'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    verifyAsync.mockResolvedValueOnce({ sub: 'demo-user', role: 'tester' });
    await expect(guard.canActivate(context('Bearer demo'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    verifyAsync.mockResolvedValueOnce({ sub: 'merchant-1', sid: 'session-1' });
    getSession.mockResolvedValueOnce(null);
    await expect(guard.canActivate(context('Bearer revoked'))).rejects.toThrow('Session revoked');
    verifyAsync.mockResolvedValueOnce({ sub: 'merchant-1', sid: 'session-2' });
    getSession.mockResolvedValueOnce('merchant-2');
    await expect(guard.canActivate(context('Bearer mismatched'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it.each([
    {},
    { sub: '', sid: 'session-1' },
    { sub: 'merchant-1', sid: '' },
    { sub: 1, sid: 'session-1' },
    { sub: 'merchant-1', sid: null },
  ])('rejects malformed identity claims %j', async (claims) => {
    verifyAsync.mockResolvedValue(claims);
    await expect(guard.canActivate(context('Bearer malformed'))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(getSession).not.toHaveBeenCalled();
  });
});
