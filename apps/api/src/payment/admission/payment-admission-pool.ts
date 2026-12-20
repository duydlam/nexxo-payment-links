// nexxo-fp: 38f21217
import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';

import { isPublicToken } from '../../invoice/public-token.util';

import { lockForCharge } from './payment-admission.repository';
import { PaymentAdmission } from './payment-admission.transaction';
import {
  ADMISSION_CAPACITY,
  ADMISSION_REGISTRATION_MS,
  ADMISSION_UNAVAILABLE_MESSAGE,
  IDLE_TRANSACTION_TIMEOUT_MS,
  CHARGE_STATEMENT_TIMEOUT_MS,
} from '../payment.constants';

// Allow an HTTP request a short, bounded interval to register with PostgreSQL.
// Expiry waits out this interval without holding its exclusive intake lock.

export function registrationWait(expiresAt: Date, now: Date) {
  return Math.max(0, expiresAt.getTime() + ADMISSION_REGISTRATION_MS - now.getTime());
}

// Keep charge admission and its transaction independent of the ordinary pool.
// The transaction holds the intake lock until the attempt or rejection commits.
@Injectable()
export class PaymentAdmissionPool implements OnModuleDestroy {
  private readonly pool: DataSource;
  private opening?: Promise<DataSource>;
  private active = 0;

  constructor(db: DataSource) {
    if (db.options.type !== 'postgres') throw new Error('PostgreSQL required');
    this.pool = new DataSource({
      ...db.options,
      poolSize: ADMISSION_CAPACITY,
      extra: { ...db.options.extra, max: ADMISSION_CAPACITY, idleTimeoutMillis: 0 },
    });
  }

  private acquireSlot(): void {
    if (this.active >= ADMISSION_CAPACITY)
      throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
    this.active++;
  }

  private source(): Promise<DataSource> {
    if (!this.opening) {
      this.opening = this.pool.initialize().catch((error: unknown) => {
        this.opening = undefined;
        throw error;
      });
    }
    return this.opening;
  }

  async prepare(): Promise<void> {
    const db = await this.source();
    const runners = Array.from({ length: ADMISSION_CAPACITY }, () => db.createQueryRunner());
    try {
      // Reserve all connections before serving requests, avoiding a pool queue.
      const connections = await Promise.allSettled(runners.map((runner) => runner.connect()));
      const failure = connections.find((result) => result.status === 'rejected');
      if (failure) throw failure.reason;
    } finally {
      await Promise.all(runners.map((runner) => runner.release()));
    }
  }

  async admit(
    token: string,
    receivedAt: Date,
    started: number,
  ): Promise<PaymentAdmission | undefined> {
    if (!isPublicToken(token)) return undefined;
    this.acquireSlot();
    let runner: QueryRunner | undefined;
    try {
      const db = await this.source();
      runner = db.createQueryRunner();
      const invoice = await this.reserve(runner, token, receivedAt, started);
      if (!invoice) {
        await runner.rollbackTransaction();
        await runner.release();
        this.active--;
        return undefined;
      }
      await runner.query(
        `SET LOCAL idle_in_transaction_session_timeout = '${IDLE_TRANSACTION_TIMEOUT_MS}ms'`,
      );
      await runner.query(`SET LOCAL statement_timeout = '${CHARGE_STATEMENT_TIMEOUT_MS}ms'`);
      return new PaymentAdmission(runner, invoice, () => this.active--);
    } catch {
      if (runner) {
        if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
        await runner.release().catch(() => undefined);
      }
      this.active--;
      // Registration timeouts and pool failures are retryable.
      throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
    }
  }

  private async reserve(runner: QueryRunner, token: string, receivedAt: Date, started: number) {
    await runner.connect();
    await runner.startTransaction();
    await runner.query(`SET LOCAL statement_timeout = '${ADMISSION_REGISTRATION_MS}ms'`);
    const invoice = await lockForCharge(runner.manager, token, receivedAt);
    if (performance.now() - started > ADMISSION_REGISTRATION_MS) {
      throw new ServiceUnavailableException(ADMISSION_UNAVAILABLE_MESSAGE);
    }
    return invoice;
  }

  async transaction<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    // A queued request could expire before it obtains the intake lock. Reject
    // immediately so the caller can retry with its original idempotency key.
    this.acquireSlot();
    try {
      return await (await this.source()).transaction(work);
    } finally {
      this.active--;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.opening) {
      await this.opening;
      if (this.pool.isInitialized) await this.pool.destroy();
    }
  }
}
