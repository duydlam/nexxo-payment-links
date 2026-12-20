// nexxo-fp: 635f7a85
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';

import { MerchantRepository } from '../merchant/repositories/merchant.repository';
import { RedisService } from '../redis/redis.service';

import {
  ARGON2ID_ALGORITHM,
  ARGON2_MEMORY_COST_KIB,
  ARGON2_PARALLELISM,
  ARGON2_TIME_COST,
  AUTH_MESSAGES,
  DEFAULT_JWT_TTL_SECONDS,
  JWT_TTL_CONFIG_KEY,
} from './auth.constants';
import type { AuthResult, MerchantIdentity, RequestIdentity } from './auth.types';
import type { LoginDto, RegisterDto } from './dto/auth.dto';

function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

function hashPassword(password: string): Promise<string> {
  return hash(password, {
    algorithm: ARGON2ID_ALGORITHM,
    memoryCost: ARGON2_MEMORY_COST_KIB,
    timeCost: ARGON2_TIME_COST,
    parallelism: ARGON2_PARALLELISM,
  });
}

function merchantIdentity({ id, email, displayName }: MerchantIdentity): MerchantIdentity {
  return { id, email, displayName };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DataSource,
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
    private readonly merchantRepository: MerchantRepository,
  ) {}

  async register(input: RegisterDto): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const displayName = input.displayName.trim();
    const passwordHash = await hashPassword(input.password);
    let issuedSessionId: string | undefined;
    try {
      return await this.db.transaction(async (tx) => {
        const merchant = await this.merchantRepository.createIfAbsent(
          email,
          displayName,
          passwordHash,
          tx,
        );
        if (!merchant) throw new ConflictException(AUTH_MESSAGES.emailAlreadyUsed);
        issuedSessionId = randomUUID();
        return this.issueSession(merchant, issuedSessionId);
      });
    } catch (error) {
      // Redis is outside PostgreSQL's transaction, so compensate if the DB
      // cannot commit after the allowlist entry was written.
      if (issuedSessionId) {
        try {
          await this.redis.deleteSession(issuedSessionId);
        } catch {
          // Preserve the original registration failure.
        }
      }
      throw error;
    }
  }

  async login(input: LoginDto): Promise<AuthResult> {
    const email = normalizeEmail(input.email);
    const merchant = await this.merchantRepository.findByEmail(email);
    if (!merchant || !(await verify(merchant.passwordHash, input.password))) {
      throw new UnauthorizedException(AUTH_MESSAGES.invalidCredentials);
    }
    return this.issueSession(merchant);
  }

  private async issueSession(
    row: MerchantIdentity,
    sessionId: string = randomUUID(),
  ): Promise<AuthResult> {
    const ttl = Number(
      this.config.get<string>(JWT_TTL_CONFIG_KEY, String(DEFAULT_JWT_TTL_SECONDS)),
    );
    if (!Number.isSafeInteger(ttl) || ttl < 1) throw new Error(`Invalid ${JWT_TTL_CONFIG_KEY}`);
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    const accessToken = await this.jwt.signAsync({ sub: row.id, sid: sessionId, exp: expiresAt });
    await this.redis.setSession(sessionId, row.id, expiresAt);
    return { accessToken, sessionId, merchant: merchantIdentity(row) };
  }

  async session(
    identity: RequestIdentity,
  ): Promise<{ sessionId: string; merchant: MerchantIdentity }> {
    const merchant = await this.merchantRepository.findById(identity.sub);
    if (!merchant) throw new UnauthorizedException(AUTH_MESSAGES.sessionRevoked);
    return { sessionId: identity.sid, merchant: merchantIdentity(merchant) };
  }

  async logout(identity: RequestIdentity): Promise<void> {
    await this.redis.deleteSession(identity.sid);
  }
}
