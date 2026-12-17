// nexxo-fp: ff0f3a42
import { NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  const signAsync = vi.fn();
  const config = {
    get: vi.fn(),
  } as unknown as ConfigService;
  const jwtService = { signAsync } as unknown as JwtService;
  let service: AuthService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AuthService(config, jwtService);
  });

  it('issues a short-lived token with dummy identity only when explicitly enabled outside production', async () => {
    vi.spyOn(config, 'get').mockImplementation((key: string) => {
      if (key === 'AUTH_DEMO_ENABLED') return 'true';
      if (key === 'NODE_ENV') return 'test';
      return undefined;
    });
    signAsync.mockResolvedValue('signed-demo-token');

    await expect(service.createDemoToken()).resolves.toEqual({
      accessToken: 'signed-demo-token',
    });
    expect(signAsync).toHaveBeenCalledWith(
      { sub: 'demo-user-001', email: 'demo@nexxo.local', role: 'tester' },
      { expiresIn: '5m' },
    );
  });

  it.each([
    ['disabled flag', 'false', 'test'],
    ['production environment', 'true', 'production'],
  ])('does not issue a demo token when %s', async (_reason, enabled, environment) => {
    vi.spyOn(config, 'get').mockImplementation((key: string) => {
      if (key === 'AUTH_DEMO_ENABLED') return enabled;
      if (key === 'NODE_ENV') return environment;
      return undefined;
    });

    await expect(service.createDemoToken()).rejects.toBeInstanceOf(NotFoundException);
    expect(signAsync).not.toHaveBeenCalled();
  });

  it('returns the authenticated identity to a service caller', () => {
    const identity = { sub: 'user-7', email: 'user@example.com', role: 'tester' };
    expect(service.getRequestContext(identity)).toEqual(identity);
  });
});
