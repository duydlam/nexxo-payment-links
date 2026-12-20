// nexxo-fp: df6ee5f4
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
import { InvoiceController } from '../src/invoice/invoice.controller';
import { InvoiceCancellationService } from '../src/invoice/invoice-cancellation.service';
import { InvoiceRepository } from '../src/invoice/invoice.repository';
import { InvoiceService } from '../src/invoice/invoice.service';
import { MockProviderService } from '../src/payment/provider/mock-provider.service';
import { PaymentAdmissionService } from '../src/payment/admission/payment-admission.service';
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
      controllers: [AuthController, InvoiceController, PaymentController],
      providers: [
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
