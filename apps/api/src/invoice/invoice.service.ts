// nexxo-fp: 9c7fa4ac
import { BadRequestException, ConflictException, Inject, Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { AUDIT_EVENT } from '../audit/audit.constants';
import { audit } from '../audit/audit.repository';
import { paymentSettings, type PaymentSettings, settings } from '../config/payment-settings';
import { PaymentService } from '../payment/payment.service';
import { MERCHANT_PAGE_SIZE, type Page } from '../persistence/merchant-page';
import { runInBatches } from '../persistence/batch.util';
import { requestKey, saveKey } from '../persistence/request-key.repository';

import type { CreateInvoiceDto } from './dto/create-invoice.dto';
import { InvoiceCancellationService } from './invoice-cancellation.service';
import { normalizeInvoiceAmount } from './invoice-creation.util';
import { INVOICE_REFRESH_CONCURRENCY, INVOICE_ERROR, INVOICE_STATUS } from './invoice.constants';

import { InvoiceRepository } from './invoice.repository';
import type { Invoice } from './invoice.types';
import { createPublicToken, isPublicToken, publicLinkNotFound } from './public-token.util';

@Injectable()
export class InvoiceService {
  constructor(
    private readonly db: DataSource,
    private readonly payments: PaymentService,
    private readonly invoices: InvoiceRepository,
    private readonly cancellation: InvoiceCancellationService,
    @Inject(paymentSettings.KEY) private readonly paymentConfig: PaymentSettings = settings(),
  ) {}

  async list(merchantId: string, after?: string): Promise<Page<Invoice>> {
    const page = await this.invoices.pageIds(this.db.manager, merchantId, after);
    if (!page.length) return { items: [] };
    const ids = page.slice(0, MERCHANT_PAGE_SIZE).map((row) => row.id);
    const nextCursor = page.length > ids.length ? ids[ids.length - 1] : undefined;
    const stale = await this.invoices.dueForRefresh(this.db.manager, merchantId, ids);
    await runInBatches(stale, INVOICE_REFRESH_CONCURRENCY, (row) => this.payments.refresh(row.id));
    return { items: await this.invoices.listOwned(this.db.manager, merchantId, ids), nextCursor };
  }

  async get(merchantId: string, id: string): Promise<Invoice> {
    await this.invoices.assertOwned(this.db.manager, merchantId, id);
    await this.payments.refresh(id);
    return this.invoices.owned(this.db.manager, merchantId, id);
  }

  private async rejectCreate(merchantId: string, reason: string): Promise<never> {
    await audit(this.db.manager, AUDIT_EVENT.INVOICE_CREATE_REJECTED, {
      merchantId,
      reason,
      details: { actor: 'merchant' },
    });
    throw new BadRequestException(reason);
  }

  async create(
    merchantId: string,
    key: string | undefined,
    input: CreateInvoiceDto,
  ): Promise<Invoice> {
    if (!key?.trim()) return this.rejectCreate(merchantId, INVOICE_ERROR.MISSING_IDEMPOTENCY_KEY);
    const normalized = normalizeInvoiceAmount(input.amount);
    if (normalized.exceedsLimit)
      return this.rejectCreate(merchantId, INVOICE_ERROR.AMOUNT_TOO_LARGE);
    const amount = normalized.amount;
    const payload = { amount, currency: input.currency, description: input.description.trim() };
    const decision = await this.db.transaction((tx) =>
      this.createOnce(tx, merchantId, key, payload),
    );
    if ('error' in decision) throw new ConflictException(decision.error);
    return this.get(merchantId, decision.id);
  }

  private async createOnce(
    tx: EntityManager,
    merchantId: string,
    key: string,
    payload: CreateInvoiceDto,
  ): Promise<{ id: string } | { error: string }> {
    const request = await requestKey(tx, 'invoice:' + merchantId, key, payload);
    if (request.mismatch) {
      await audit(tx, AUDIT_EVENT.INVOICE_CREATE_REJECTED, {
        merchantId,
        reason: INVOICE_ERROR.IDEMPOTENCY_MISMATCH,
        details: { actor: 'merchant' },
      });
      return { error: INVOICE_ERROR.IDEMPOTENCY_MISMATCH };
    }
    if (request.resultId) {
      await audit(tx, AUDIT_EVENT.INVOICE_CREATE_RETRY, {
        merchantId,
        invoiceId: request.resultId,
        details: { actor: 'merchant' },
      });
      return { id: request.resultId };
    }

    return this.insertInvoice(tx, merchantId, request.hash, payload);
  }

  private async insertInvoice(
    tx: EntityManager,
    merchantId: string,
    hash: string,
    payload: CreateInvoiceDto,
  ): Promise<{ id: string }> {
    const { amount } = payload;
    const status = amount === '0' ? INVOICE_STATUS.PAID : INVOICE_STATUS.UNPAID;
    const row = await this.invoices.create(tx, {
      merchantId,
      token: createPublicToken(),
      description: payload.description,
      amount,
      currency: payload.currency,
      status,
      ttlMs: this.paymentConfig.linkTtlMs,
    });
    await saveKey(tx, hash, { resultId: row.id });
    await audit(tx, AUDIT_EVENT.INVOICE_CREATED, {
      merchantId,
      invoiceId: row.id,
      details: {
        actor: 'merchant',
        before: null,
        after: status,
        amount,
        currency: payload.currency,
      },
    });
    return { id: row.id };
  }

  async cancel(merchantId: string, id: string): Promise<Invoice> {
    return this.cancellation.cancel(merchantId, id);
  }

  async publicInvoice(token: string) {
    if (!isPublicToken(token)) throw publicLinkNotFound();
    const id = await this.invoices.publicId(this.db.manager, token);
    if (!id) throw publicLinkNotFound();
    await this.payments.refresh(id);
    const invoice = await this.invoices.publicByToken(this.db.manager, token);
    if (!invoice) throw publicLinkNotFound();
    return invoice;
  }
}
