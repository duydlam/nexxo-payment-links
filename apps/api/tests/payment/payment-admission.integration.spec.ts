// nexxo-fp: 0f349e1a
import { Test } from '@nestjs/testing';
import { request } from 'node:http';
import { PaymentIdempotencyFacade } from '../../src/payment/facades/payment-idempotency.facade';
import { PaymentCacheService } from '../../src/payment/cache/payment-cache.service';
import { PaymentAdmissionService } from '../../src/payment/admission/payment-admission.service';
import { PaymentController } from '../../src/payment/payment.controller';
import { paymentAdmissionMiddleware } from '../../src/payment/admission/payment-admission.middleware';
import { type INestApplication, ValidationPipe, ServiceUnavailableException } from '@nestjs/common';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { OutboxRepository } from '../../src/outbox/outbox.repository';
import { PaymentScan } from '../../src/outbox/payment-scan.service';
import { integration, testDb, testPayments } from '../testing';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';
import { PaymentAdmissionPool } from '../../src/payment/admission/payment-admission-pool';
import { PaymentService } from '../../src/payment/payment.service';

integration('payment admission with independent pools', () => {
  let http: INestApplication;
  let origin: string;
  let db: DataSource;
  let main: DataSource;
  let intake: PaymentAdmissionPool;
  let payments: PaymentService;
  let replica: PaymentService;
  const command = { method: 'card' as const, outcome: 'success' as const };

  beforeAll(async () => {
    db = await testDb();
    if (db.options.type !== 'postgres') throw new Error('PostgreSQL required');
    main = await new DataSource({ ...db.options, extra: { max: 1 } }).initialize();
    intake = new PaymentAdmissionPool(main);
    await intake.prepare();
    payments = testPayments(main, new MockProviderService(main), intake);
    replica = testPayments(db, new MockProviderService(db));
    const moduleRef = await Test.createTestingModule({
      controllers: [PaymentController],
      providers: [
        { provide: PaymentService, useValue: payments },
        PaymentIdempotencyFacade,
        { provide: PaymentAdmissionService, useValue: new PaymentAdmissionService(intake) },
        {
          provide: PaymentCacheService,
          useValue: { read: async () => null, write: () => undefined },
        },
      ],
    }).compile();
    http = moduleRef.createNestApplication({ logger: false });
    http.use(paymentAdmissionMiddleware(intake, main));
    http.setGlobalPrefix('api');
    http.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true }));
    await http.listen(0, '127.0.0.1');
    origin = await http.getUrl();
  }, 60000);

  afterAll(async () => {
    await http?.close();
    await intake?.onModuleDestroy();
    if (main?.isInitialized) await main.destroy();
    if (db?.isInitialized) await db.destroy();
  }, 60000);

  async function invoice(ttl: number) {
    const merchant = randomUUID();
    const token = randomBytes(32).toString('hex');
    await db.query(
      'INSERT INTO merchants(id,email,display_name,password_hash) VALUES($1,$2,$3,$4)',
      [merchant, merchant + '@example.test', 'Test merchant', 'unused'],
    );
    const [row] = await db.query(
      `INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
       VALUES($1,$2,'Test',100,'VND','unpaid',clock_timestamp()+$3*interval '1 millisecond')
       RETURNING id, expires_at`,
      [merchant, token, ttl],
    );
    return { id: row.id as string, token, expiresAt: row.expires_at as Date };
  }

  async function waitUntil(probe: () => Promise<boolean>) {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      if (await probe()) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    throw new Error('Timed out waiting for database lock');
  }

  async function waitForKey(key: string) {
    const hash = createHash('sha256')
      .update(JSON.stringify(['payment', key]))
      .digest('hex');
    await waitUntil(async () => {
      const [row] = await db.query(
        'SELECT pg_try_advisory_xact_lock(hashtextextended($1,0)) AS available',
        ['key:' + hash],
      );
      return !row.available;
    });
  }

  it.each([true, false])(
    'arbitrates expiry and replay after a blocked charge, commit=%s',
    async (commit) => {
      const item = await invoice(1500);
      const key = randomUUID();
      if (!commit) {
        await db.query(`CREATE FUNCTION reject_admission_attempt() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Test rollback'; END $$;
        CREATE TRIGGER reject_admission_attempt BEFORE INSERT ON attempts
        FOR EACH ROW EXECUTE FUNCTION reject_admission_attempt()`);
      }
      const rowLock = db.createQueryRunner();
      const busyMain = main.createQueryRunner();
      await rowLock.connect();
      await rowLock.startTransaction();
      await busyMain.connect();
      const tasks: Promise<unknown>[] = [];
      try {
        await rowLock.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
        // The ordinary pool has no free connection throughout admission.
        const original = payments.charge(
          item.token,
          key,
          command,
          new Date(item.expiresAt.getTime() - 1),
        );
        const originalResult = original.then(
          (value) => ({ value }),
          (error: unknown) => ({ error }),
        );
        tasks.push(originalResult);
        await waitForKey(key);
        await db.query(
          `SELECT pg_sleep(GREATEST(0, EXTRACT(EPOCH FROM (expires_at-clock_timestamp()))) + 0.03)
         FROM invoices WHERE id=$1`,
          [item.id],
        );
        const sweep = replica.refresh(item.id, 'sweep');
        tasks.push(sweep);
        await waitUntil(async () => {
          const [row] = await db.query(
            "SELECT EXISTS(SELECT 1 FROM pg_locks WHERE locktype='advisory' AND NOT granted) AS waiting",
          );
          return row.waiting;
        });
        const replay = payments
          .charge(item.token, key, command, new Date(item.expiresAt.getTime() + 1))
          .then(
            (value) => ({ value }),
            (error: unknown) => ({ error }),
          );
        tasks.push(replay);
        const [before] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
        expect(before.status).toBe('unpaid');
        await rowLock.commitTransaction();
        const first = await originalResult;
        await busyMain.release();
        const second = await replay;
        await sweep;
        if (commit) {
          expect(first).toHaveProperty('value.status', 'pending');
          expect(second).toHaveProperty(
            'value.reference',
            'value' in first ? first.value.reference : '',
          );
        } else {
          expect(first).toHaveProperty('error');
          expect(second).toHaveProperty('error.message', 'Payment link đã hết hạn');
        }
        const [counts] = await db.query(
          `SELECT (SELECT count(*) FROM attempts WHERE invoice_id=$1) AS attempts,
          (SELECT count(*) FROM outbox o JOIN attempts a ON a.id=o.attempt_id
            WHERE a.invoice_id=$1) AS outbox,
          (SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_RETRY') AS retries,
          (SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='INVOICE_EXPIRED') AS expired,
          (SELECT count(*) FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_REJECTED'
            AND reason='expired') AS rejected`,
          [item.id],
        );
        expect(counts).toEqual({
          attempts: commit ? '1' : '0',
          outbox: commit ? '2' : '0',
          retries: commit ? '1' : '0',
          expired: commit ? '0' : '1',
          rejected: commit ? '0' : '1',
        });
        if (commit) {
          await db.query(
            `UPDATE outbox SET due_at=clock_timestamp()
             WHERE kind='MOCK_PROVIDER_RESULT' AND attempt_id IN
               (SELECT id FROM attempts WHERE invoice_id=$1)`,
            [item.id],
          );
          await new PaymentScan(new OutboxRepository(db), replica).run();
        } else {
          await expect(payments.charge(item.token, key, command, new Date())).rejects.toThrow(
            'Payment link đã hết hạn',
          );
        }
        const [final] = await db.query(
          `SELECT i.status, count(c.attempt_id) AS charges FROM invoices i
           LEFT JOIN attempts a ON a.invoice_id=i.id
           LEFT JOIN mock_charges c ON c.attempt_id=a.id
           WHERE i.id=$1 GROUP BY i.status`,
          [item.id],
        );
        expect(final).toEqual(
          commit ? { status: 'paid', charges: '1' } : { status: 'expired', charges: '0' },
        );
      } finally {
        if (rowLock.isTransactionActive) await rowLock.rollbackTransaction();
        await busyMain.release();
        await rowLock.release();
        await Promise.allSettled(tasks);
        if (!commit) {
          await db.query(
            'DROP TRIGGER reject_admission_attempt ON attempts; DROP FUNCTION reject_admission_attempt()',
          );
        }
      }
    },
    15000,
  );

  it('rejects excess admission immediately so a queued request cannot expire silently', async () => {
    const item = await invoice(60000);
    const rowLock = db.createQueryRunner();
    await rowLock.connect();
    await rowLock.startTransaction();
    const tasks: Promise<unknown>[] = [];
    try {
      await rowLock.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
      for (let i = 0; i < 4; i++) {
        const key = randomUUID();
        tasks.push(payments.charge(item.token, key, command, new Date()).catch(() => undefined));
        await waitForKey(key);
      }
      await expect(
        payments.charge(item.token, randomUUID(), command, new Date()),
      ).rejects.toBeInstanceOf(ServiceUnavailableException);
      await rowLock.commitTransaction();
    } finally {
      if (rowLock.isTransactionActive) await rowLock.rollbackTransaction();
      await rowLock.release();
      await Promise.allSettled(tasks);
    }
  }, 15000);

  // Send the HTTP headers and only the first byte. Nest cannot validate the DTO yet.
  function begin(token: string, key = randomUUID()) {
    const req = request(origin + '/api/public/' + token + '/charge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key },
    });
    const status = new Promise<number>((resolve) => {
      req.on('response', (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on('error', () => resolve(0));
    });
    req.write('{');
    return {
      status,
      abort: () => req.destroy(),
      finish: (body: object = command) => req.end(JSON.stringify(body).slice(1)),
    };
  }

  async function waitForReaders(count: number) {
    await waitUntil(async () => {
      const [row] =
        await db.query(`SELECT count(*)::int AS n FROM pg_locks WHERE locktype='advisory'
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND mode='ShareLock' AND granted`);
      return row.n === count;
    });
  }

  it.each(['disconnect', 'database'] as const)(
    'keeps B admitted when A rolls back (%s) while expiry waits',
    async (cause) => {
      if (cause === 'database') {
        await db.query(`CREATE FUNCTION rollback_card() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Rollback only A'; END $$;
        CREATE TRIGGER rollback_card BEFORE INSERT ON attempts
        FOR EACH ROW WHEN (NEW.method='card') EXECUTE FUNCTION rollback_card()`);
      }
      const item = await invoice(1200);
      const rowLock = db.createQueryRunner();
      await rowLock.connect();
      await rowLock.startTransaction();
      await rowLock.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
      const key = randomUUID();
      const firstKey = randomUUID();
      const a = begin(item.token, firstKey);
      const b = begin(item.token, key);
      let sweep: Promise<void> | undefined;
      try {
        await waitForReaders(2);
        if (cause === 'database') {
          a.finish();
          await waitForKey(firstKey);
          b.finish({ ...command, method: 'qr' });
          await waitForKey(key);
        }
        await db.query(
          `SELECT pg_sleep(greatest(0,extract(epoch from (expires_at-clock_timestamp())))+0.3) FROM invoices WHERE id=$1`,
          [item.id],
        );
        sweep = replica.refresh(item.id, 'sweep');
        await waitUntil(
          async () =>
            (
              await db.query(`SELECT 1 FROM pg_locks WHERE locktype='advisory'
        AND database=(SELECT oid FROM pg_database WHERE datname=current_database()) AND NOT granted`)
            ).length > 0,
        );
        if (cause === 'disconnect') {
          a.abort();
          await waitForReaders(1);
          b.finish({ ...command, method: 'qr' });
          await waitForKey(key);
        }
        await rowLock.commitTransaction();
        if (cause === 'database') expect(await a.status).toBe(500);
        expect(await b.status).toBe(201);
        await sweep;
        const [state] = await db.query(
          `SELECT i.status,
       (SELECT count(*)::int FROM attempts WHERE invoice_id=i.id) attempts,
       (SELECT count(*)::int FROM audit_events WHERE invoice_id=i.id AND event='INVOICE_EXPIRED') expired,
       (SELECT count(*)::int FROM outbox o JOIN attempts a ON a.id=o.attempt_id WHERE a.invoice_id=i.id) jobs
       FROM invoices i WHERE i.id=$1`,
          [item.id],
        );
        expect(state).toEqual({ status: 'pending', attempts: 1, expired: 0, jobs: 2 });
        const replay = begin(item.token, key);
        replay.finish({ ...command, method: 'qr' });
        expect(await replay.status).toBe(201);
      } finally {
        a.abort();
        b.abort();
        if (rowLock.isTransactionActive) await rowLock.rollbackTransaction();
        await rowLock.release();
        await sweep;
        if (cause === 'database')
          await db.query('DROP TRIGGER rollback_card ON attempts; DROP FUNCTION rollback_card()');
      }
    },
    15000,
  );

  it('drops invalid bodies, releases disconnected and timed out reservations, and bounds capacity', async () => {
    const item = await invoice(30000);
    const held = Array.from({ length: 4 }, () => begin(item.token));
    try {
      await waitForReaders(4);
      const excess = begin(item.token);
      excess.finish();
      expect(await excess.status).toBe(503);
      held[0].abort();
      held[1].finish({ method: 'invalid' });
      held[2].abort();
      expect(await held[1].status).toBe(400);
      expect(await held[3].status).toBe(408);
      await waitUntil(
        async () =>
          (
            await db.query(
              "SELECT id FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_REJECTED' AND reason IN ('admission_unavailable','body_timeout')",
              [item.id],
            )
          ).length === 2,
      );
      const events = await db.query(
        "SELECT reason,details FROM audit_events WHERE invoice_id=$1 AND event='PAYMENT_REJECTED' ORDER BY reason",
        [item.id],
      );
      expect(events.map((e: { reason: string }) => e.reason)).toEqual([
        'admission_unavailable',
        'body_timeout',
      ]);
      expect(JSON.stringify(events)).not.toContain(item.token);
      expect(events[1].details.actor).toBe('payer');
      await waitForReaders(0);
      expect(await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [item.id])).toEqual([]);
      const next = begin(item.token);
      next.finish();
      expect(await next.status).toBe(201);
    } finally {
      held.forEach((entry) => entry.abort());
    }
  }, 15000);

  it('lets a pre-deadline HTTP arrival register after the sweep first observes expiry', async () => {
    const item = await invoice(30000);
    const original = intake.admit.bind(intake);
    let sweep: Promise<void> | undefined;
    // Hold the middleware between capturing arrival and opening its transaction.
    // Move only this fixture's deadline to 1 ms after the captured arrival.
    const delayed = vi
      .spyOn(intake, 'admit')
      .mockImplementationOnce(async (token, receivedAt, started) => {
        await db.query('UPDATE invoices SET expires_at=$2 WHERE id=$1', [
          item.id,
          new Date(receivedAt.getTime() + 1),
        ]);
        await db.query('SELECT pg_sleep(0.01)');
        sweep = replica.refresh(item.id, 'sweep');
        await new Promise((resolve) => setTimeout(resolve, 40));
        return original(token, receivedAt, started);
      });
    try {
      const client = begin(item.token);
      client.finish();
      expect(await client.status).toBe(201);
      expect(delayed).toHaveBeenCalledOnce();
      await sweep;
      expect(await db.query('SELECT status FROM invoices WHERE id=$1', [item.id])).toEqual([
        { status: 'pending' },
      ]);
      expect(
        await db.query(
          "SELECT id FROM audit_events WHERE invoice_id=$1 AND event='INVOICE_EXPIRED'",
          [item.id],
        ),
      ).toEqual([]);
    } finally {
      delayed.mockRestore();
      await sweep;
    }
  });

  it('declines registration outside its budget and releases the transaction', async () => {
    const item = await invoice(30000);
    await expect(
      intake.admit(item.token, new Date(), performance.now() - 1000),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
    await waitForReaders(0);
  });
});
