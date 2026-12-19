// nexxo-fp: da9586fc
import { DataSource } from 'typeorm';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { MerchantService } from './merchant/merchant.service';
import { MockProviderService } from './payment/mock-provider.service';
import { PaymentService } from './payment/payment.service';
import { integration, testDb } from './testing';

integration('payment link boundaries', () => {
  let admin: DataSource;
  let db: DataSource;
  let merchant: MerchantService;
  let payments: PaymentService;
  let merchantId: string;
  const cutoff = new Date('2030-01-01T00:00:00.000Z');
  const input = { amount: '100', currency: 'VND' as const, description: 'Boundary' };
  const command = { method: 'card' as const, outcome: 'success' as const };

  async function clock(instant: Date) {
    await db.query('UPDATE controlled_clock.instant SET value=$1', [instant]);
  }

  beforeAll(async () => {
    admin = await testDb();
    await admin.query(`CREATE SCHEMA controlled_clock;
      CREATE TABLE controlled_clock.instant (value timestamptz NOT NULL);
      INSERT INTO controlled_clock.instant VALUES ('2030-01-01T00:00:00Z');
      CREATE FUNCTION controlled_clock.clock_timestamp() RETURNS timestamptz
      LANGUAGE sql VOLATILE AS 'SELECT value FROM controlled_clock.instant';`);
    // Explicitly place pg_catalog last so service SQL uses the controlled clock.
    db = await new DataSource({
      ...admin.options,
      extra: { options: '-c search_path=controlled_clock,public,pg_catalog' },
    }).initialize();
    const [probe] = await db.query('SELECT clock_timestamp() AS now');
    expect(probe.now).toEqual(cutoff);
    const [row] = await db.query(
      "INSERT INTO merchants(email,display_name,password_hash) VALUES ('boundary@example.test','Boundary','unused') RETURNING id",
    );
    merchantId = row.id;
    payments = new PaymentService(db, new MockProviderService(db));
    merchant = new MerchantService(db, payments);
  });

  afterAll(async () => {
    if (db?.isInitialized) await db.destroy();
    if (admin?.isInitialized) await admin.destroy();
  });

  async function invoice(key: string) {
    await clock(new Date(cutoff.getTime() - 1000));
    const result = await merchant.create(merchantId, key, input);
    await db.query('UPDATE invoices SET expires_at=$1 WHERE id=$2', [cutoff, result.id]);
    return result;
  }

  it.each([-1, 0, 1])('checks a new request at expiry %+i ms', async (offset) => {
    const item = await invoice('expiry-' + offset);
    await clock(new Date(cutoff.getTime() + offset));
    const charge = payments.charge(item.token, 'expiry-payment-' + offset, command);
    if (offset < 0) {
      await expect(charge).resolves.toMatchObject({ status: 'pending' });
    } else {
      await expect(charge).rejects.toThrow('Payment link đã hết hạn');
    }
    const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
      item.id,
    ]);
    expect(count).toBe(offset < 0 ? '1' : '0');
    expect((await merchant.get(merchantId, item.id)).status).toBe(
      offset < 0 ? 'pending' : 'expired',
    );
  });

  async function waitForIntake(id: string, shared: boolean) {
    // Probe with an incompatible transaction lock until the service owns its lock.
    const fn = shared ? 'pg_try_advisory_xact_lock' : 'pg_try_advisory_xact_lock_shared';
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const [row] = await db.query(`SELECT ${fn}(hashtextextended($1,0)) AS acquired`, [
        'intake:' + id,
      ]);
      if (!row.acquired) return;
    }
    throw new Error('Service did not acquire intake lock');
  }

  it.each([25000, 29999, 30000, 30001])(
    'starts the timeout clock after 10s of lock contention, result at %i ms',
    async (elapsed) => {
      const item = await invoice('delay-' + elapsed);
      const blocker = db.createQueryRunner();
      await blocker.connect();
      await blocker.startTransaction();
      try {
        await blocker.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
        const admittedAt = new Date(cutoff.getTime() - 1);
        await clock(admittedAt);
        const admitted = payments.charge(item.token, 'clock-' + elapsed, command);
        await waitForIntake(item.id, true);
        const started = new Date(admittedAt.getTime() + 10000);
        await clock(started);
        await blocker.commitTransaction();
        const view = await admitted;
        const [attempt] = await db.query('SELECT * FROM attempts WHERE reference=$1', [
          view.reference,
        ]);
        expect(attempt.created_at).toEqual(started);
        const received = new Date(started.getTime() + elapsed);
        await clock(received);
        await payments.receive(attempt.id, 'clock-' + elapsed, 'success', received);
        const result = await payments.readAttempt(item.token, view.reference);
        const timely = elapsed < 30000;
        expect(result.status).toBe(timely ? 'succeeded' : 'failed');
        expect(result.invoice.status).toBe(timely ? 'paid' : 'expired');
        expect(
          await db.query('SELECT reason FROM reconciliations WHERE attempt_id=$1', [attempt.id]),
        ).toEqual(timely ? [] : [{ reason: 'Late Success' }]);
      } finally {
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }
    },
  );

  it.each(['cancel', 'charge'] as const)(
    'serializes %s first against the other operation',
    async (first) => {
      const item = await invoice('order-' + first);
      const blocker = db.createQueryRunner();
      await blocker.connect();
      await blocker.startTransaction();
      try {
        await blocker.query('SELECT id FROM invoices WHERE id=$1 FOR UPDATE', [item.id]);
        // A fresh invoice needs no refresh. Skip that preliminary read so the
        // cancellation transaction itself can be held at the invoice row.
        if (first === 'cancel') vi.spyOn(payments, 'refresh').mockResolvedValueOnce();
        const cancel = () => merchant.cancel(merchantId, item.id);
        const charge = () => payments.charge(item.token, 'order-payment-' + first, command);
        const winner = first === 'cancel' ? cancel() : charge();
        await waitForIntake(item.id, first === 'charge');
        const loser = first === 'cancel' ? charge() : cancel();
        // Attach rejection handlers before releasing the blocker.
        const results = Promise.allSettled([winner, loser]);
        await blocker.commitTransaction();
        const [a, b] = await results;
        expect(a.status).toBe('fulfilled');
        expect(b.status).toBe('rejected');
        const [row] = await db.query('SELECT status FROM invoices WHERE id=$1', [item.id]);
        const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
          item.id,
        ]);
        expect(row.status).toBe(first === 'cancel' ? 'cancelled' : 'pending');
        expect(count).toBe(first === 'cancel' ? '0' : '1');
      } finally {
        vi.restoreAllMocks();
        if (blocker.isTransactionActive) await blocker.rollbackTransaction();
        await blocker.release();
      }
    },
  );

  it('counts every replay and rejection without creating extra work', async () => {
    const item = await invoice('replay');
    await merchant.create(merchantId, 'replay', input);
    await merchant.create(merchantId, 'replay', input);
    for (let i = 0; i < 2; i++) {
      await expect(
        merchant.create(merchantId, 'replay', { ...input, description: 'Changed' }),
      ).rejects.toThrow();
      await expect(merchant.create(merchantId, undefined, input)).rejects.toThrow();
    }
    await payments.charge(item.token, 'replay-payment', command);
    await payments.charge(item.token, 'replay-payment', command);
    await payments.charge(item.token, 'replay-payment', command);
    for (let i = 0; i < 2; i++) {
      await expect(
        payments.charge(item.token, 'replay-payment', { ...command, outcome: 'fail' }),
      ).rejects.toThrow();
      await expect(payments.charge(item.token, undefined, command)).rejects.toThrow();
      await expect(payments.charge(item.token, 'blocked-payment', command)).rejects.toThrow();
    }
    const events: { event: string; reason: string | null; count: string }[] = await db.query(
      'SELECT event,reason,count(*) FROM audit_events WHERE invoice_id=$1 OR (merchant_id=$2 AND invoice_id IS NULL) GROUP BY event,reason',
      [item.id, merchantId],
    );
    const count = (event: string, reason: string | null) =>
      Number(events.find((row) => row.event === event && row.reason === reason)?.count ?? 0);
    expect(count('INVOICE_CREATE_RETRY', null)).toBe(2);
    expect(count('INVOICE_CREATE_REJECTED', 'Idempotency key đã dùng với nội dung khác')).toBe(2);
    expect(count('INVOICE_CREATE_REJECTED', 'Idempotency-Key là bắt buộc')).toBe(2);
    expect(count('PAYMENT_RETRY', null)).toBe(2);
    expect(count('PAYMENT_RETRY', 'pending')).toBe(1);
    expect(count('PAYMENT_REJECTED', 'key_mismatch')).toBe(2);
    expect(count('PAYMENT_REJECTED', 'missing_key')).toBe(2);
    expect(count('PAYMENT_REJECTED', 'pending')).toBe(2);
    const [{ attempts, outbox }] = await db.query(
      `SELECT (SELECT count(*) FROM attempts WHERE invoice_id=$1) AS attempts,
              (SELECT count(*) FROM outbox o JOIN attempts a ON a.id=o.attempt_id WHERE a.invoice_id=$1) AS outbox`,
      [item.id],
    );
    expect([attempts, outbox]).toEqual(['1', '2']);
  });
});
