// nexxo-fp: c7c17d19
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DataSource } from 'typeorm';
import { MockProviderService } from '../../src/payment/provider/mock-provider.service';
import { PaymentService } from '../../src/payment/payment.service';
import { integration, testDb, testPayments } from '../testing';
import { CreateInvoiceDto } from '../../src/invoice/dto/create-invoice.dto';
import { InvoiceService } from '../../src/invoice/invoice.service';
import { InvoiceCancellationService } from '../../src/invoice/invoice-cancellation.service';
import { InvoiceRepository } from '../../src/invoice/invoice.repository';
import { ReconciliationRepository } from '../../src/reconciliation/reconciliation.repository';
import { seed } from '../../src/scripts/seed-local';

const fixtureCache = { purge: async () => undefined, timeoutMs: 1 };

describe('invoice input validation', () => {
  it('requires a nonblank description within 255 characters and integer minor units', async () => {
    const valid = { amount: '125', currency: 'USD', description: 'x'.repeat(255) };
    expect(await validate(plainToInstance(CreateInvoiceDto, valid))).toHaveLength(0);
    for (const invalid of [
      { description: '' },
      { description: 'x'.repeat(254) + '❤️' },
      { description: 'abc\0def' },
      { description: '   ' },
      { description: 'x'.repeat(256) },
      { amount: '1.25' },
      { amount: '1e5' },
      { amount: '-1' },
      { amount: 125 },
      { currency: 'EUR' },
    ]) {
      expect(
        (await validate(plainToInstance(CreateInvoiceDto, { ...valid, ...invalid }))).length,
      ).toBeGreaterThan(0);
    }
  });
});

integration('merchant invoices and reconciliation', () => {
  let db: DataSource;
  let payments: PaymentService;
  let merchant: InvoiceService;
  let reads: ReconciliationRepository;
  let a: string;
  let b: string;
  const input = { amount: '100', currency: 'VND' as const, description: 'Invoice' };
  const command = { method: 'card' as const, outcome: 'success' as const };

  beforeAll(async () => {
    db = await testDb();
    payments = testPayments(db, new MockProviderService(db));
    const repository = new InvoiceRepository();
    merchant = new InvoiceService(
      db,
      payments,
      repository,
      new InvoiceCancellationService(db, payments, repository),
    );
    reads = new ReconciliationRepository(db);
    const rows = await db.query(
      `INSERT INTO merchants(email,display_name,password_hash) VALUES
       ('a@example.test','Merchant A','unused'),('b@example.test','Merchant B','unused') RETURNING id`,
    );
    [a, b] = rows.map((row: { id: string }) => row.id);
  });

  afterAll(async () => {
    if (db) await db.destroy();
  });

  it('serializes concurrent creation, scopes keys to merchants and audits retries and rejections', async () => {
    const results = await Promise.all([
      merchant.create(a, 'same-key', input),
      merchant.create(a, 'same-key', { ...input, amount: '000100' }),
    ]);
    expect(results[0].id).toBe(results[1].id);
    expect(results[0].token).toBe(results[1].token);
    expect(results[0].expiresAt).toEqual(results[1].expiresAt);
    await expect(
      merchant.create(a, 'same-key', { ...input, description: 'different' }),
    ).rejects.toBeInstanceOf(ConflictException);
    await expect(merchant.create(a, undefined, input)).rejects.toBeInstanceOf(BadRequestException);
    const other = await merchant.create(b, 'same-key', input);
    expect(other.id).not.toBe(results[0].id);
    const events = await db.query(
      'SELECT event FROM audit_events WHERE merchant_id=$1 AND event LIKE $2',
      [a, 'INVOICE_CREATE%'],
    );
    expect(events.map((row: { event: string }) => row.event).sort()).toEqual(
      [
        'INVOICE_CREATED',
        'INVOICE_CREATE_REJECTED',
        'INVOICE_CREATE_REJECTED',
        'INVOICE_CREATE_RETRY',
      ].sort(),
    );
    const [{ count }] = await db.query('SELECT count(*) FROM invoices WHERE id=$1', [
      results[0].id,
    ]);
    expect(count).toBe('1');
  });

  it('enforces ownership and exposes exactly six public fields', async () => {
    const invoice = await merchant.create(a, 'private', input);
    expect((await merchant.list(b)).items.some((item) => item.id === invoice.id)).toBe(false);
    for (const id of [invoice.id, '00000000-0000-0000-0000-000000000000', 'malformed']) {
      await expect(merchant.get(b, id)).rejects.toThrow('Không tìm thấy invoice');
      await expect(merchant.cancel(b, id)).rejects.toThrow('Không tìm thấy invoice');
    }
    const publicView = await merchant.publicInvoice(invoice.token);
    expect(Object.keys(publicView).sort()).toEqual(
      ['merchantName', 'description', 'amount', 'currency', 'status', 'expiresAt'].sort(),
    );
    expect(publicView.merchantName).toBe('Merchant A');
    for (const token of ['bad', '0'.repeat(64), invoice.token.slice(1)]) {
      await expect(merchant.publicInvoice(token)).rejects.toBeInstanceOf(NotFoundException);
      await expect(merchant.publicInvoice(token)).rejects.toThrow(
        'Payment link không tồn tại hoặc không hợp lệ',
      );
    }
    expect((await reads.forMerchant(b)).items).toEqual([]);
  });

  it('preserves exact bigint amounts and creates zero invoices without payment work', async () => {
    const zero = await merchant.create(a, 'zero', { ...input, amount: '0' });
    expect(zero.status).toBe('paid');
    expect(await merchant.publicInvoice(zero.token)).toMatchObject({ amount: '0', status: 'paid' });
    const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
      zero.id,
    ]);
    expect(count).toBe('0');
    for (const currency of ['VND', 'USD'] as const) {
      const max = await merchant.create('' + a, 'max-' + currency, {
        ...input,
        currency,
        amount: '9223372036854775807',
      });
      expect(max.amount).toBe('9223372036854775807');
      await expect(
        merchant.create(a, 'overflow-' + currency, {
          ...input,
          currency,
          amount: '9223372036854775808',
        }),
      ).rejects.toThrow('Số tiền vượt giới hạn hỗ trợ');
    }
    await expect(merchant.cancel(a, zero.id)).rejects.toBeInstanceOf(ConflictException);
  });

  it('cancels once, rejects pending and expired, and keeps links readable', async () => {
    const invoice = await merchant.create(a, 'cancel', input);
    expect((await merchant.cancel(a, invoice.id)).status).toBe('cancelled');
    expect((await merchant.cancel(a, invoice.id)).status).toBe('cancelled');
    expect((await merchant.publicInvoice(invoice.token)).status).toBe('cancelled');
    const pending = await merchant.create(a, 'pending', input);
    await payments.charge(pending.token, 'pending-charge', command);
    await expect(merchant.cancel(a, pending.id)).rejects.toBeInstanceOf(ConflictException);
    const expired = await merchant.create(a, 'expired', input);
    await db.query(
      "UPDATE invoices SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",
      [expired.id],
    );
    await expect(merchant.cancel(a, expired.id)).rejects.toThrow('Invoice đã hết hạn');
    const paid = await merchant.create(a, 'terminal-paid', { ...input, amount: '0' });
    await expect(merchant.cancel(a, paid.id)).rejects.toThrow('Invoice đã thanh toán');
    expect((await merchant.get(a, paid.id)).status).toBe('paid');
    const rejected = await db.query(
      `SELECT event, reason FROM audit_events WHERE invoice_id IN ($1,$2)
       AND event IN ('INVOICE_CANCELLED','INVOICE_CANCEL_REJECTED') ORDER BY id`,
      [expired.id, paid.id],
    );
    expect(rejected).toEqual([
      { event: 'INVOICE_CANCEL_REJECTED', reason: 'Invoice đã hết hạn' },
      { event: 'INVOICE_CANCEL_REJECTED', reason: 'Invoice đã thanh toán' },
    ]);
    expect((await merchant.get(a, expired.id)).status).toBe('expired');
    const events = await db.query(
      'SELECT event FROM audit_events WHERE invoice_id=$1 ORDER BY id',
      [invoice.id],
    );
    expect(events.map((row: { event: string }) => row.event)).toEqual([
      'INVOICE_CREATED',
      'INVOICE_CANCELLED',
      'INVOICE_CANCEL_RETRY',
    ]);
  });

  it('serializes cancellation against payment without creating contradictory state', async () => {
    for (let index = 0; index < 6; index++) {
      const invoice = await merchant.create(a, 'race-' + index, input);
      const [cancel, charge] = await Promise.allSettled([
        merchant.cancel(a, invoice.id),
        payments.charge(invoice.token, 'race-payment-' + index, command),
      ]);
      expect(
        [cancel.status, charge.status].filter((status) => status === 'fulfilled'),
      ).toHaveLength(1);
      const current = await merchant.get(a, invoice.id);
      const [{ count }] = await db.query('SELECT count(*) FROM attempts WHERE invoice_id=$1', [
        invoice.id,
      ]);
      expect(current.status).toBe(cancel.status === 'fulfilled' ? 'cancelled' : 'pending');
      expect(count).toBe(cancel.status === 'fulfilled' ? '0' : '1');
    }
  });

  it('seeds read-only reconciliation twice and cleans only owned rows, preserving user invoices', async () => {
    await seed(db, false, fixtureCache);
    await seed(db, false, fixtureCache);
    const [{ id }] = await db.query("SELECT id FROM merchants WHERE email='seed@example.test'");
    const rows = (await reads.forMerchant(id)).items;
    expect(rows).toHaveLength(2);
    expect(rows.map((row) => row.reason).sort()).toEqual(
      ['Late Success', 'Potential Duplicate Payment'].sort(),
    );
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'invoiceId',
          'attemptId',
          'transactionId',
          'amount',
          'currency',
          'method',
          'reason',
          'createdAt',
        ].sort(),
      );
    }
    expect((await reads.forMerchant(b)).items).toEqual([]);
    const userInvoice = await merchant.create(id, 'user-created', input);
    await seed(db, true, fixtureCache);
    await seed(db, true, fixtureCache);
    expect((await reads.forMerchant(id)).items).toEqual([]);
    expect((await merchant.get(id, userInvoice.id)).id).toBe(userInvoice.id);
    await seed(db, false, fixtureCache);
    expect((await reads.forMerchant(id)).items).toHaveLength(2);
    await seed(db, true, fixtureCache);
    expect((await merchant.get(id, userInvoice.id)).id).toBe(userInvoice.id);
  });

  it('refuses to overwrite or remove a non-seed account', async () => {
    await db.query("DELETE FROM audit_events WHERE event='LOCAL_SEED_MARKER'");
    // The seed account is now unmarked and has a user invoice, so it must remain untouched.
    await expect(seed(db, false, fixtureCache)).rejects.toThrow(
      'Local seed email is already in use',
    );
    await seed(db, true, fixtureCache);
    const [{ count }] = await db.query(
      "SELECT count(*) FROM merchants WHERE email='seed@example.test'",
    );
    expect(count).toBe('1');
  });
});
