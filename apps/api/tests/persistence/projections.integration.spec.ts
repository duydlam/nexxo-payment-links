// nexxo-fp: 91aeaf5e
import type { DataSource } from 'typeorm';
import { afterAll, beforeAll, expect, it } from 'vitest';

import { InvoiceRepository } from '../../src/invoice/invoice.repository';
import { MerchantEntity } from '../../src/merchant/entities/merchant.entity';
import { MerchantRepository } from '../../src/merchant/repositories/merchant.repository';
import { lockJobs } from '../../src/outbox/job.repository';
import { lockedInvoice } from '../../src/payment/payment.repository';
import { lockAttempt, orderedReceipts } from '../../src/payment/settlement/settlement.repository';
import { integration, testDb } from '../testing';

const fields = (value: object | null | undefined) => Object.keys(value ?? {}).sort();

integration('TypeORM projections', () => {
  let db: DataSource;
  let merchantId: string;
  let invoiceId: string;
  let attemptId: string;

  beforeAll(async () => {
    db = await testDb();
    const [row] = await db.query(`
 WITH merchant AS (
 INSERT INTO merchants(email,display_name,password_hash) VALUES ('projection@example.test','Projection','unused') RETURNING id
 ), invoice AS (
 INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at)
 SELECT id,'projection','Demo',100,'USD','pending',now() FROM merchant RETURNING id,merchant_id
 ), attempt AS (
 INSERT INTO attempts(invoice_id,reference,method,outcome,status,due_at,timeout_at)
 SELECT id,'ref','card','success','pending',now(),now() FROM invoice RETURNING id,invoice_id
 )
 SELECT i.id,i.merchant_id,a.id AS attempt_id FROM invoice i JOIN attempt a ON a.invoice_id=i.id`);
    merchantId = row.merchant_id;
    invoiceId = row.id;
    attemptId = row.attempt_id;
    await db.query(
      "INSERT INTO outbox(attempt_id,kind,due_at) VALUES ($1,'PAYMENT_TIMEOUT',now())",
      [attemptId],
    );
    await db.query(
      "INSERT INTO receipts(attempt_id,transaction_id,outcome) VALUES ($1,'ref','success')",
      [attemptId],
    );
  });
  afterAll(async () => {
    await db?.destroy();
  });

  it('loads the credential field only for sign-in', async () => {
    const entities = db.getRepository(MerchantEntity);
    const merchants = new MerchantRepository(entities);
    expect((await entities.findOneByOrFail({ id: merchantId })).passwordHash).toBeUndefined();
    expect(fields(await merchants.findById(merchantId))).toEqual(['displayName', 'email', 'id']);
    expect(fields(await merchants.findByEmail('projection@example.test'))).toEqual([
      'displayName',
      'email',
      'id',
      'passwordHash',
    ]);
  });

  it('returns only checkout fields from the public join', async () => {
    const { publicByToken } = new InvoiceRepository();
    const row = await publicByToken(db.manager, 'projection');
    expect(fields(row)).toEqual([
      'amount',
      'currency',
      'description',
      'expiresAt',
      'merchantName',
      'status',
    ]);
  });

  it('locks only the payment rows needed and projects settlement fields', async () => {
    await db.transaction(async (tx) => {
      const invoice = await lockedInvoice(tx, invoiceId);
      const attempt = await lockAttempt(tx, attemptId);
      const [job] = await lockJobs(tx, attemptId);
      const [receipt] = await orderedReceipts(tx, attemptId);
      expect(fields(invoice)).toEqual([
        'amount',
        'currency',
        'expires_at',
        'id',
        'merchant_id',
        'status',
      ]);
      expect(fields(attempt)).toEqual(['id', 'method', 'status', 'timeout_at', 'transaction_id']);
      expect(fields(job)).toEqual(['id', 'kind', 'recoveries', 'status']);
      expect(fields(receipt)).toEqual([
        'outcome',
        'processed_at',
        'receipt_sequence',
        'received_at',
        'transaction_id',
      ]);
    });
  });
});
