// nexxo-fp: eab6e565
import { Injectable, OnModuleDestroy, ServiceUnavailableException } from '@nestjs/common';
import { DataSource, type EntityManager, type QueryRunner } from 'typeorm';
import { isPublicToken } from '../merchant/public-token';

const capacity = 4;

// Allow an HTTP request a short, bounded interval to register with PostgreSQL.
// Expiry waits out this interval without holding its exclusive intake lock.
const admissionRegistrationMs = 250;

export function registrationWait(expiresAt: Date, now: Date) {
  return Math.max(0, expiresAt.getTime() + admissionRegistrationMs - now.getTime());
}

interface AdmittedInvoice {
  id: string;
  status: string;
  merchant_id: string;
  amount: string;
  currency: string;
  admitted_at: Date;
}

// An early reservation only protects invoices still eligible at HTTP arrival.
// After parsing, direct calls and replays must also see terminal invoices.
export async function lockForCharge(
  tx: EntityManager,
  token: string,
  reserveAt?: Date,
): Promise<AdmittedInvoice | undefined> {
  if (!isPublicToken(token)) return undefined;
  const [invoice] = await tx.query(
    `SELECT id,status,merchant_id,amount,currency,coalesce($2::timestamptz,clock_timestamp()) AS admitted_at,
            pg_advisory_xact_lock_shared(hashtextextended('intake:' || id::text, 0))
     FROM invoices WHERE token=$1
       AND ($2::timestamptz IS NULL OR (status IN ('unpaid','pending') AND expires_at > $2))`,
    [token, reserveAt ?? null],
  );
  return invoice;
}

export class PaymentAdmission {
  private state: 'open' | 'running' | 'closed' = 'open';

  constructor(
    private readonly runner: QueryRunner,
    readonly invoice: AdmittedInvoice,
    private readonly releaseSlot: () => void,
  ) {}

  get isOpen() {
    return this.state === 'open';
  }

  async run<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    if (!this.isOpen) throw new ServiceUnavailableException('Vui lòng thử lại');
    this.state = 'running';
    try {
      const result = await work(this.runner.manager);
      await this.runner.commitTransaction();
      return result;
    } catch (error) {
      if (this.runner.isTransactionActive) await this.runner.rollbackTransaction();
      throw error;
    } finally {
      await this.release();
    }
  }

  async close(): Promise<void> {
    if (!this.isOpen) return;
    this.state = 'closed';
    try {
      if (this.runner.isTransactionActive) await this.runner.rollbackTransaction();
    } finally {
      await this.release();
    }
  }

  private async release() {
    this.state = 'closed';
    try {
      await this.runner.release();
    } finally {
      this.releaseSlot();
    }
  }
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
      poolSize: capacity,
      extra: { ...db.options.extra, max: capacity, idleTimeoutMillis: 0 },
    });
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
    const runners = Array.from({ length: capacity }, () => db.createQueryRunner());
    try {
      // Reserve all connections before serving requests, avoiding a pool queue.
      for (const runner of runners) await runner.connect();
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
    if (this.active >= capacity) throw new ServiceUnavailableException('Vui lòng thử lại');
    this.active++;
    let runner: QueryRunner | undefined;
    try {
      const db = await this.source();
      runner = db.createQueryRunner();
      await runner.connect();
      await runner.startTransaction();
      await runner.query(`SET LOCAL statement_timeout = '${admissionRegistrationMs}ms'`);
      const invoice = await lockForCharge(runner.manager, token, receivedAt);
      if (performance.now() - started > admissionRegistrationMs) {
        throw new ServiceUnavailableException('Vui lòng thử lại');
      }
      if (!invoice) {
        await runner.rollbackTransaction();
        await runner.release();
        this.active--;
        return undefined;
      }
      await runner.query("SET LOCAL idle_in_transaction_session_timeout = '10000ms'");
      await runner.query("SET LOCAL statement_timeout = '60000ms'");
      return new PaymentAdmission(runner, invoice, () => this.active--);
    } catch {
      if (runner) {
        if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
        await runner.release().catch(() => undefined);
      }
      this.active--;
      // Registration timeouts and pool failures are retryable.
      throw new ServiceUnavailableException('Vui lòng thử lại');
    }
  }

  async transaction<T>(work: (tx: EntityManager) => Promise<T>): Promise<T> {
    // A queued request could expire before it obtains the intake lock. Reject
    // immediately so the caller can retry with its original idempotency key.
    if (this.active >= capacity) throw new ServiceUnavailableException('Vui lòng thử lại');
    this.active++;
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
