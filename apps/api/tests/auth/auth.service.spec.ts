// nexxo-fp: c03e4dd4
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { DataSource } from 'typeorm';
import { RedisService } from '../../src/redis/redis.service';
import { MerchantRepository } from '../../src/merchant/repositories/merchant.repository';
import { MerchantEntity } from '../../src/merchant/entities/merchant.entity';
import { integration, testDb } from '../testing';
import { RegisterDto } from '../../src/auth/dto/auth.dto';
import { AuthService } from '../../src/auth/auth.service';
import { JwtAuthGuard } from '../../src/auth/jwt-auth.guard';

describe('registration validation', () => {
  it.each([
    ['', false],
    ['   ', false],
    ['x'.repeat(100), true],
    ['x'.repeat(99) + '😀', true],
    ['x'.repeat(99) + '❤️', false],
    ['a\0b', false],
    ['x'.repeat(101), false],
  ])('validates display name %s', async (displayName, valid) => {
    const input = plainToInstance(RegisterDto, {
      email: 'merchant@example.test',
      password: 'test-password-123',
      displayName,
    });
    expect((await validate(input)).length === 0).toBe(valid);
  });

  it('requires a registration password', async () => {
    const input = plainToInstance(RegisterDto, {
      email: 'merchant@example.test',
      password: 'short',
      displayName: 'M',
    });
    expect((await validate(input)).length).toBeGreaterThan(0);
  });
});

integration('merchant authentication and independent sessions', () => {
  let db: DataSource;
  let redis: RedisService;
  let auth: AuthService;
  let merchants: MerchantRepository;
  let guard: JwtAuthGuard;
  const config = new ConfigService({
    REDIS_HOST: '127.0.0.1',
    REDIS_PORT: '16389',
    JWT_TTL_SECONDS: '3600',
  });
  const jwt = new JwtService({ secret: 'integration-test-signing-key' });
  const input = {
    email: 'merchant@example.test',
    password: 'test-password-123',
    displayName: 'Merchant',
  };

  function context(token: string): ExecutionContext {
    return {
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: 'Bearer ' + token } }),
      }),
    } as unknown as ExecutionContext;
  }

  beforeAll(async () => {
    db = await testDb();
    redis = new RedisService(config);
    await redis.onModuleInit();
    merchants = new MerchantRepository(db.getRepository(MerchantEntity));
    auth = new AuthService(jwt, redis, config, merchants);
    guard = new JwtAuthGuard(jwt, redis);
  });

  afterAll(async () => {
    if (redis) await redis.onModuleDestroy();
    if (db) await db.destroy();
  });

  it('registers once concurrently, hashes passwords and returns distinct sessions', async () => {
    const results = await Promise.allSettled([auth.register(input), auth.register(input)]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.find((result) => result.status === 'rejected');
    expect(rejected?.reason.message).toBe('Email đã được sử dụng');
    const [{ password_hash }] = await db.query(
      'SELECT password_hash FROM merchants WHERE email=$1',
      [input.email],
    );
    expect(password_hash.startsWith('$argon2id$')).toBe(true);
    expect(password_hash === input.password).toBe(false);

    const first = await auth.login(input);
    const second = await auth.login(input);
    expect(first.sessionId).not.toBe(second.sessionId);
    await expect(guard.canActivate(context(first.accessToken))).resolves.toBe(true);
    await expect(guard.canActivate(context(second.accessToken))).resolves.toBe(true);
    await auth.logout({ sub: first.merchant.id, sid: first.sessionId });
    await expect(guard.canActivate(context(first.accessToken))).rejects.toThrow('Session revoked');
    await expect(guard.canActivate(context(second.accessToken))).resolves.toBe(true);
    await auth.logout({ sub: second.merchant.id, sid: second.sessionId });
  });

  it('returns the same error for an unknown email and a wrong password', async () => {
    for (const credentials of [
      { email: input.email, password: 'x' },
      { email: 'missing@example.test', password: 'x' },
    ]) {
      await expect(auth.login(credentials)).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(auth.login(credentials)).rejects.toThrow('Email hoặc mật khẩu không chính xác');
    }
  });

  it('rolls back registration and removes a possibly written session when Redis rejects', async () => {
    const failingRedis = {
      setSession: async () => {
        throw new Error('Redis unavailable');
      },
      deleteSession: async () => undefined,
    } as unknown as RedisService;
    const isolated = new AuthService(jwt, failingRedis, config, merchants);
    await expect(
      isolated.register({
        ...input,
        email: 'redis-failure@example.test',
      }),
    ).rejects.toThrow('Redis unavailable');
    const [{ count }] = await db.query('SELECT count(*) FROM merchants WHERE email=$1', [
      'redis-failure@example.test',
    ]);
    expect(count).toBe('0');
  });

  it('rolls back registration when JWT signing fails before a session is stored', async () => {
    const sign = vi.spyOn(jwt, 'signAsync').mockRejectedValueOnce(new Error('JWT signing failed'));
    await expect(
      auth.register({
        ...input,
        email: 'jwt-failure@example.test',
      }),
    ).rejects.toThrow('JWT signing failed');
    const [{ count }] = await db.query('SELECT count(*) FROM merchants WHERE email=$1', [
      'jwt-failure@example.test',
    ]);
    expect(count).toBe('0');
    sign.mockRestore();
  });

  it('removes an allowlisted session when registration commit fails', async () => {
    const insert = vi
      .spyOn(merchants, 'createIfAbsent')
      .mockRejectedValueOnce(new Error('commit failed'));
    let sessionId: string | undefined;
    const originalSetSession = redis.setSession.bind(redis);
    const setSession = vi.spyOn(redis, 'setSession').mockImplementation(async (...args) => {
      sessionId = args[0];
      await originalSetSession(...args);
    });
    await expect(auth.register({ ...input, email: 'commit-failure@example.test' })).rejects.toThrow(
      'commit failed',
    );
    if (!sessionId) throw new Error('Missing test session');
    await expect(redis.getSession(sessionId)).resolves.toBeNull();
    const [{ count }] = await db.query('SELECT count(*) FROM merchants WHERE email=$1', [
      'commit-failure@example.test',
    ]);
    expect(count).toBe('0');
    setSession.mockRestore();
    insert.mockRestore();
  });

  it('rejects expired JWTs without extending the session', async () => {
    const token = await jwt.signAsync({
      sub: 'merchant',
      sid: 'session',
      exp: Math.floor(Date.now() / 1000) - 1,
    });
    await expect(guard.canActivate(context(token))).rejects.toThrow('Bearer token is invalid');
  });
});
