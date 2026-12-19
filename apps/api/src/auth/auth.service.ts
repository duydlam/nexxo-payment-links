// nexxo-fp: 635f7a85
import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { hash, verify } from '@node-rs/argon2';
import { DataSource } from 'typeorm';
import { RedisService } from '../redis/redis.service';
import type { LoginDto, RegisterDto } from './auth.dto';
import type { AuthResult, MerchantIdentity, RequestIdentity } from './auth.types';

interface MerchantRow {
  id: string;
  email: string;
  display_name: string;
  password_hash: string;
}

function merchantIdentity(row: MerchantRow): MerchantIdentity {
  return { id: row.id, email: row.email, displayName: row.display_name };
}

@Injectable()
export class AuthService {
  constructor(
    private readonly db: DataSource,
    private readonly jwt: JwtService,
    private readonly redis: RedisService,
    private readonly config: ConfigService,
  ) {}

  async register(input: RegisterDto): Promise<AuthResult> {
    const email = input.email.trim().toLowerCase();
    const displayName = input.displayName.trim();
    const passwordHash = await hash(input.password, {
      algorithm: 2, // Argon2id in the native binding (isolatedModules disallows const enum imports).
      memoryCost: 19456,
      timeCost: 2,
      parallelism: 1,
    });
    let issuedSessionId: string | undefined;
    try {
      return await this.db.transaction(async (tx) => {
        const rows: MerchantRow[] = await tx.query(
          `INSERT INTO merchants (email, display_name, password_hash)
           VALUES ($1, $2, $3) ON CONFLICT (email) DO NOTHING
           RETURNING id, email, display_name, password_hash`,
          [email, displayName, passwordHash],
        );
        if (!rows.length) throw new ConflictException('Email đã được sử dụng');
        issuedSessionId = randomUUID();
        const result = await this.issueSession(rows[0], issuedSessionId);
        return result;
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
    const rows: MerchantRow[] = await this.db.query(
      'SELECT id, email, display_name, password_hash FROM merchants WHERE email = $1',
      [input.email.trim().toLowerCase()],
    );
    if (!rows.length || !(await verify(rows[0].password_hash, input.password))) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác');
    }
    return this.issueSession(rows[0]);
  }

  private async issueSession(
    row: MerchantRow,
    sessionId: string = randomUUID(),
  ): Promise<AuthResult> {
    const ttl = Number(this.config.get<string>('JWT_TTL_SECONDS', '3600'));
    if (!Number.isSafeInteger(ttl) || ttl < 1) throw new Error('Invalid JWT_TTL_SECONDS');
    const expiresAt = Math.floor(Date.now() / 1000) + ttl;
    const accessToken = await this.jwt.signAsync({ sub: row.id, sid: sessionId, exp: expiresAt });
    await this.redis.setSession(sessionId, row.id, expiresAt);
    return { accessToken, sessionId, merchant: merchantIdentity(row) };
  }

  async session(
    identity: RequestIdentity,
  ): Promise<{ sessionId: string; merchant: MerchantIdentity }> {
    const rows: MerchantRow[] = await this.db.query(
      'SELECT id, email, display_name FROM merchants WHERE id = $1',
      [identity.sub],
    );
    if (!rows.length) throw new UnauthorizedException('Session revoked');
    return { sessionId: identity.sid, merchant: merchantIdentity(rows[0]) };
  }

  async logout(identity: RequestIdentity): Promise<void> {
    await this.redis.deleteSession(identity.sid);
  }
}
