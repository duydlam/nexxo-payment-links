// nexxo-fp: a798f367
import { afterAll, beforeAll, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { integration, testDb } from './testing';
import { migrate } from '../src/schema';
import { lock } from '../src/persistence/transaction-lock';
import { requestKey, saveKey } from '../src/persistence/request-key.repository';
import { settings } from '../src/config/payment-settings';

integration('PostgreSQL invariants', () => {
  let db: DataSource;
  beforeAll(async () => {
    db = await testDb();
  });
  afterAll(async () => {
    await db?.destroy();
  });
  it('serializes concurrent migrations and keeps the initial version', async () => {
    await Promise.all([migrate(db), migrate(db)]);
    expect(await db.query('select * from payment_migrations')).toHaveLength(1);
  });
  it.each(['commit', 'rollback'])(
    'expiry yields to an admitted payment until %s',
    async (action) => {
      const intake = db.createQueryRunner(),
        expiry = db.createQueryRunner();
      await Promise.all([intake.connect(), expiry.connect()]);
      try {
        await intake.startTransaction();
        await expiry.startTransaction();
        await lock(intake.manager, 'intake:probe', true);
        const [{ pid }] = await expiry.query('select pg_backend_pid() pid');
        const check = lock(expiry.manager, 'intake:probe');
        await expect
          .poll(
            async () => (await db.query('select cardinality(pg_blocking_pids($1)) n', [pid]))[0].n,
          )
          .toBe(1);
        if (action === 'commit') await intake.commitTransaction();
        else await intake.rollbackTransaction();
        await check;
      } finally {
        for (const runner of [intake, expiry]) {
          if (runner.isTransactionActive) await runner.rollbackTransaction();
          await runner.release();
        }
      }
    },
  );
  it('normalizes payload order and isolates merchant keys from payments', async () => {
    await db.transaction(async (tx) => {
      const first = await requestKey(tx, 'invoice:a', 'same', { amount: '1', currency: 'USD' });
      await saveKey(tx, first.hash, { rejection: 'rejected' });
      expect(
        await requestKey(tx, 'invoice:a', 'same', { currency: 'USD', amount: '1' }),
      ).toMatchObject({ mismatch: false, rejection: 'rejected' });
      expect((await requestKey(tx, 'invoice:a', 'same', { amount: '2' })).mismatch).toBe(true);
      for (const scope of ['invoice:b', 'payment'])
        expect((await requestKey(tx, scope, 'same', {})).hash).not.toBe(first.hash);
    });
  });
  it('blocks a second pending or successful payment independent of application checks', async () => {
    const [{ id }] =
      await db.query(`WITH m AS (INSERT INTO merchants(email,display_name,password_hash) VALUES('schema@example.test','Schema','unused') RETURNING id)
 INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
 SELECT id,'sample','sample',1,'USD','pending',now() FROM m RETURNING id`);
    const insert = (status: string) =>
      db.query(
        `INSERT INTO attempts(invoice_id,reference,method,outcome,status,due_at,timeout_at)
 VALUES($1,gen_random_uuid()::text,'qr','success',$2,now(),now())`,
        [id, status],
      );
    await insert('pending');
    await expect(insert('pending')).rejects.toMatchObject({ code: '23505' });
    await db.query("UPDATE attempts SET status='succeeded' WHERE invoice_id=$1", [id]);
    await expect(insert('succeeded')).rejects.toMatchObject({ code: '23505' });
  });
});
it('rejects invalid clock settings before startup', () => {
  const old = process.env.PAYMENT_SCAN_INTERVAL_MS;
  try {
    process.env.PAYMENT_SCAN_INTERVAL_MS = '0';
    expect(() => settings()).toThrow('PAYMENT_SCAN_INTERVAL_MS');
  } finally {
    if (old === undefined) delete process.env.PAYMENT_SCAN_INTERVAL_MS;
    else process.env.PAYMENT_SCAN_INTERVAL_MS = old;
  }
});
