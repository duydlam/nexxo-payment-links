// nexxo-fp: 30fa9f01
import { ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DataSource } from 'typeorm';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { JwtAuthGuard } from './auth/jwt-auth.guard';
import { MerchantController } from './merchant/merchant.controller';
import { MerchantService } from './merchant/merchant.service';
import { MockProviderService } from './payment/mock-provider.service';
import { PaymentController } from './payment/payment.controller';
import { PaymentService } from './payment/payment.service';
import { RedisService } from './redis/redis.service';
import { InvoiceValidationFilter } from './validation.filter';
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
      controllers: [AuthController, MerchantController, PaymentController],
      providers: [
        { provide: DataSource, useValue: db },
        { provide: ConfigService, useValue: config },
        { provide: JwtService, useValue: jwt },
        { provide: RedisService, useValue: redis },
        AuthService,
        MerchantService,
        PaymentService,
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
    const invoice = await http.get(MerchantService).create(merchantId, 'invoice-http', {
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
});
