// nexxo-fp: df6ee5f4
import { CacheService } from '../src/cache/cache.service';
import { PublicPaymentLinkFacade } from '../src/invoice/facades/public-payment-link.facade';
import { InvoiceIdempotencyFacade } from '../src/invoice/facades/invoice-idempotency.facade';
import { PublicPaymentLinkCacheService } from '../src/invoice/cache/public-payment-link-cache.service';
import { InvoiceIdempotencyCacheService } from '../src/invoice/cache/invoice-idempotency-cache.service';
import { PaymentIdempotencyFacade } from '../src/payment/facades/payment-idempotency.facade';
import { PaymentCacheService } from '../src/payment/cache/payment-cache.service';
import { IdempotencyCacheService } from '../src/cache/idempotency-cache.service';
import { paymentSettings, settings } from '../src/config/payment-settings';
import { Logger, ValidationPipe } from '@nestjs/common';
import { MerchantRepository } from '../src/merchant/repositories/merchant.repository';
import { MerchantEntity } from '../src/merchant/entities/merchant.entity';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { DataSource } from 'typeorm';
import { AuthController } from '../src/auth/auth.controller';
import { AuthService } from '../src/auth/auth.service';
import { JwtAuthGuard } from '../src/auth/jwt-auth.guard';
import { MERCHANT_PAGE_SIZE } from '../src/persistence/merchant-page';
import { ReconciliationController } from '../src/reconciliation/reconciliation.controller';
import { ReconciliationRepository } from '../src/reconciliation/reconciliation.repository';
import { InvoiceController } from '../src/invoice/invoice.controller';
import { InvoiceCancellationService } from '../src/invoice/invoice-cancellation.service';
import { InvoiceRepository } from '../src/invoice/invoice.repository';
import { InvoiceService } from '../src/invoice/invoice.service';
import { MockProviderService } from '../src/payment/provider/mock-provider.service';
import { PaymentAdmissionService } from '../src/payment/admission/payment-admission.service';
import { PaymentAdmissionPool } from '../src/payment/admission/payment-admission-pool';
import { PaymentSettlementService } from '../src/payment/settlement/payment-settlement.service';
import { PaymentRepository } from '../src/payment/payment.repository';
import { MockProviderResultStrategy } from '../src/payment/strategy/mock-provider-result.strategy';
import { PaymentTimeoutStrategy } from '../src/payment/strategy/payment-timeout.strategy';
import { PaymentJobStrategyFactory } from '../src/payment/strategy/payment-job-strategy.factory';
import { PaymentController } from '../src/payment/payment.controller';
import { PaymentService } from '../src/payment/payment.service';
import { RedisService } from '../src/redis/redis.service';
import { InvoiceValidationFilter } from '../src/validation.filter';
import { integration, testDb } from './testing';

integration('validation rejection HTTP audit', () => {
  let db: DataSource;
  let http: INestApplication;
  let testToken: string;
  let baseUrl: string;
  let merchantId: string;

  beforeAll(async () => {
    db = await testDb();
    const [merchant] = await db.query(
      "INSERT INTO merchants(email,display_name,password_hash) VALUES ('http@example.test','HTTP','unused') RETURNING id",
    );
    merchantId = merchant.id;
    const config = new ConfigService({ JWT_TTL_SECONDS: '3600' });
    const jwt = new JwtService({ secret: 'http-test-secret' });
    const redis = {
      getSession: async (sid: string) => (sid === 'http-session' ? merchantId : null),
      setSession: async () => undefined,
      deleteSession: async () => undefined,
    };
    const testingModule = await Test.createTestingModule({
      controllers: [ReconciliationController, AuthController, InvoiceController, PaymentController],
      providers: [
        PublicPaymentLinkFacade,
        InvoiceIdempotencyFacade,
        PublicPaymentLinkCacheService,
        InvoiceIdempotencyCacheService,
        PaymentIdempotencyFacade,
        PaymentCacheService,
        IdempotencyCacheService,
        {
          provide: CacheService,
          useValue: {
            get: async () => null,
            mget: async () => [null, null, null],
            set: () => undefined,
            evict: async () => undefined,
          },
        },

        { provide: paymentSettings.KEY, useFactory: () => settings() },
        ReconciliationRepository,
        { provide: DataSource, useValue: db },
        { provide: ConfigService, useValue: config },
        { provide: JwtService, useValue: jwt },
        { provide: RedisService, useValue: redis },
        AuthService,
        InvoiceService,
        InvoiceRepository,
        InvoiceCancellationService,
        {
          provide: MerchantRepository,
          useValue: new MerchantRepository(db.getRepository(MerchantEntity)),
        },
        PaymentService,
        PaymentAdmissionService,
        {
          provide: PaymentAdmissionPool,
          useValue: db,
        },
        PaymentSettlementService,
        PaymentRepository,
        MockProviderResultStrategy,
        PaymentTimeoutStrategy,
        PaymentJobStrategyFactory,
        MockProviderService,
        JwtAuthGuard,
      ],
    }).compile();
    http = testingModule.createNestApplication();
    http.setGlobalPrefix('api');
    http.useGlobalFilters(new InvoiceValidationFilter(db));
    http.useGlobalPipes(
      new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }),
    );
    await http.listen(0, '127.0.0.1');
    baseUrl = await http.getUrl();
    testToken = await jwt.signAsync({ sub: merchantId, sid: 'http-session' });
  });

  afterAll(async () => {
    if (http) await http.close();
    if (db) await db.destroy();
  });

  it('audits DTO validation rejection and rejects malformed input over HTTP', async () => {
    for (const path of ['/api/invoices', '/API/INVOICES/']) {
      const response = await fetch(baseUrl + path, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + testToken,
          'content-type': 'application/json',
          'idempotency-key': 'http-invalid',
        },
        body: JSON.stringify({ amount: '100.5', currency: 'VND', description: 'Bad precision' }),
      });
      expect(response.status).toBe(400);
    }
    const [{ count, reason }] = await db.query(
      `SELECT count(*), min(reason) AS reason FROM audit_events
       WHERE event='INVOICE_CREATE_REJECTED' AND merchant_id=$1 AND reason='invalid_payload'`,
      [merchantId],
    );
    expect(count).toBe('2');
    expect(reason).toBe('invalid_payload');
    const [before] = await db.query('SELECT count(*) FROM invoices WHERE merchant_id=$1', [
      merchantId,
    ]);
    expect(before.count).toBe('0');
    const valid = await fetch(baseUrl + '/api/invoices', {
      method: 'POST',
      headers: {
        authorization: 'Bearer ' + testToken,
        'content-type': 'application/json',
        'idempotency-key': 'http-invalid',
      },
      body: JSON.stringify({ amount: '100', currency: 'VND', description: 'Valid' }),
    });
    expect(valid.status).toBe(201);
    const [after] = await db.query('SELECT count(*) FROM invoices WHERE merchant_id=$1', [
      merchantId,
    ]);
    expect(after.count).toBe('1');
  });

  it('rejects an amount override without recording raw inputs or consuming a payment key', async () => {
    const invoice = await http.get(InvoiceService).create(merchantId, 'invoice-http', {
      description: 'Immutable',
      amount: '1250',
      currency: 'USD',
    });
    const url = baseUrl + '/api/public/' + invoice.token;
    const charge = (payload: object) =>
      fetch(url + '/charge', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'idempotency-key': 'http-charge' },
        body: JSON.stringify(payload),
      });
    const valid = { method: 'card', outcome: 'success' };
    expect((await charge({ ...valid, amount: '99999' })).status).toBe(400);
    const slash = await fetch(url + '/CHARGE/', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'http-charge' },
      body: JSON.stringify({ ...valid, amount: '99999' }),
    });
    expect(slash.status).toBe(400);
    const rows = await db.query(
      "SELECT reason,details FROM audit_events WHERE event='PAYMENT_REJECTED' AND invoice_id=$1",
      [invoice.id],
    );
    expect(rows).toEqual(
      Array(2).fill({
        reason: 'invalid_payload',
        details: { actor: 'payer', amount: '1250', currency: 'USD' },
      }),
    );
    expect(JSON.stringify(rows)).not.toContain(invoice.token);
    expect(JSON.stringify(rows)).not.toContain('http-charge');
    expect(JSON.stringify(rows)).not.toContain('99999');
    expect(
      await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [invoice.id]),
    ).toHaveLength(0);
    const result = await charge(valid);
    expect(result.status).toBe(201);
    const { reference } = (await result.json()) as { reference: string };
    const state = await fetch(url + '/attempts/' + reference);
    expect(await state.json()).toMatchObject({
      status: 'pending',
      invoice: { amount: '1250', currency: 'USD' },
    });
  });

  it('audits malformed charge JSON without storing body, token, or idempotency key', async () => {
    const invoice = await http.get(InvoiceService).create(merchantId, 'malformed-http', {
      description: 'Malformed JSON',
      amount: '1250',
      currency: 'USD',
    });
    const response = await fetch(baseUrl + '/api/public/' + invoice.token + '/charge', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'idempotency-key': 'malformed-private-key' },
      body: '{"method":',
    });
    expect(response.status).toBe(400);
    const rows = await db.query(
      "SELECT reason,details FROM audit_events WHERE event='PAYMENT_REJECTED' AND invoice_id=$1",
      [invoice.id],
    );
    expect(rows).toEqual([
      {
        reason: 'invalid_payload',
        details: { actor: 'payer', amount: '1250', currency: 'USD' },
      },
    ]);
    expect(JSON.stringify(rows)).not.toContain(invoice.token);
    expect(JSON.stringify(rows)).not.toContain('malformed-private-key');
    expect(JSON.stringify(rows)).not.toContain('"method":');
    expect(
      await db.query('SELECT id FROM attempts WHERE invoice_id=$1', [invoice.id]),
    ).toHaveLength(0);
  });

  it('bounds list reads and keeps cursor ownership, ordering and projections across inserts', async () => {
    const headers = { authorization: 'Bearer ' + testToken };
    const count = MERCHANT_PAGE_SIZE + 3;
    await db.query(
      `WITH batch AS (
      INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at,created_at)
      SELECT $1,gen_random_uuid()::text,'Batch',125,'USD','paid',now(),now()+interval '1 day'
      FROM generate_series(1,$2) RETURNING id
    ), attempts_created AS (
      INSERT INTO attempts(invoice_id,reference,method,outcome,status,due_at,timeout_at)
      SELECT id,gen_random_uuid()::text,'qr','success','succeeded',now(),now() FROM batch RETURNING id
    )
    INSERT INTO reconciliations(attempt_id,transaction_id,reason,created_at)
    SELECT id,gen_random_uuid()::text,'Late Success',now() FROM attempts_created`,
      [merchantId, count],
    );
    for (const path of ['invoices', 'reconciliations']) {
      const url = baseUrl + '/api/' + path;
      const first = await fetch(url, { headers });
      const cursor = first.headers.get('x-next-cursor');
      expect(cursor).toBeTruthy();
      type Item = { id?: string; transactionId?: string; description?: string };
      const rows = (await first.json()) as Item[];
      expect(rows).toHaveLength(MERCHANT_PAGE_SIZE);
      expect(rows[0]).not.toHaveProperty('cursor');
      expect(rows[0]).not.toHaveProperty('merchantId');
      if (path === 'invoices')
        await db.query(
          `INSERT INTO invoices(merchant_id,token,description,amount,currency,status,expires_at,created_at)
        VALUES ($1,gen_random_uuid()::text,'Newer',0,'USD','paid',now(),now()+interval '2 days')`,
          [merchantId],
        );
      const next = await fetch(url + '?after=' + cursor, { headers });
      expect(next.headers.has('x-next-cursor')).toBe(false);
      const tail = (await next.json()) as Item[];
      const all = [...rows, ...tail].filter(
        (row) => path === 'reconciliations' || row.description === 'Batch',
      );
      expect(all).toHaveLength(count);
      expect(new Set(all.map((row) => row.id ?? row.transactionId)).size).toBe(count);
      expect(tail.some((row: { description?: string }) => row.description === 'Newer')).toBe(false);
      const [{ id: other }] = await db.query(
        "INSERT INTO merchants(email,display_name,password_hash) VALUES(gen_random_uuid()::text,'Other','unused') RETURNING id",
      );
      if (!cursor) throw new Error('Missing pagination cursor');
      const foreign =
        path === 'invoices'
          ? await http.get(InvoiceService).list(other, cursor)
          : await http.get(ReconciliationRepository).forMerchant(other, cursor);
      expect(foreign.items).toEqual([]);
      expect((await fetch(url + '?after=invalid', { headers })).status).toBe(400);
    }
  });

  it('preserves validation responses and avoids logging request data when audit writes fail', async () => {
    const log = vi.spyOn(Logger, 'error').mockImplementation(() => undefined);
    const logInstance = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    await db.query('ALTER TABLE audit_events RENAME TO offline_audit_events');
    try {
      for (const path of ['/api/invoices', '/api/public/' + 'a'.repeat(64) + '/charge']) {
        const res = await fetch(baseUrl + path, {
          method: 'POST',
          headers: { authorization: 'Bearer ' + testToken, 'content-type': 'application/json' },
          body: JSON.stringify({ extra: 'private input' }),
          signal: AbortSignal.timeout(3000),
        });
        expect(res.status).toBe(400);
      }
      const messages = JSON.stringify([...log.mock.calls, ...logInstance.mock.calls]);
      expect(messages).toContain('Could not record invalid invoice payload');
      expect(messages).toContain('Could not record charge rejection');
      expect(
        messages.includes('private input') ||
          messages.includes(testToken) ||
          messages.includes('a'.repeat(64)),
      ).toBe(false);
    } finally {
      log.mockRestore();
      logInstance.mockRestore();
      await db.query('ALTER TABLE offline_audit_events RENAME TO audit_events');
    }
  });
});
