// nexxo-fp: 3952f30b
import { ConflictException, Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { payloadHash } from '../../cache/idempotency.util';
import { InvoiceIdempotencyCacheService } from '../cache/invoice-idempotency-cache.service';
import type { CreateInvoiceDto } from '../dto/create-invoice.dto';
import { INVOICE_ERROR } from '../invoice.constants';
import { InvoiceService } from '../invoice.service';

@Injectable()
export class InvoiceIdempotencyFacade {
  constructor(
    private readonly invoices: InvoiceService,
    private readonly cache: InvoiceIdempotencyCacheService,
  ) {}

  async create(merchantId: string, key: string | undefined, input: CreateInvoiceDto) {
    const request = await this.invoices.prepareCreate(merchantId, key, input);
    const cacheKey = this.cache.key(merchantId, request.key);
    const hash = payloadHash(request.payload);
    const snapshot = await this.cache.read(cacheKey);
    if (snapshot) {
      if (snapshot.payloadHash !== hash) {
        await this.auditHit(merchantId, null);
        throw new ConflictException(INVOICE_ERROR.IDEMPOTENCY_MISMATCH);
      }
      if (snapshot.resultId && (await this.invoices.verifyResult(merchantId, snapshot.resultId))) {
        await this.auditHit(merchantId, snapshot.resultId);
        return this.invoices.currentInvoice(merchantId, snapshot.resultId);
      }
      await this.cache.evict(cacheKey);
    }
    const resultId = await this.invoices.createPrepared(merchantId, request.key, request.payload);
    this.cache.write(cacheKey, hash, resultId);
    return this.invoices.currentInvoice(merchantId, resultId);
  }

  private async auditHit(merchantId: string, id: string | null) {
    try {
      await this.invoices.recordCreateDecision(merchantId, id);
    } catch {
      Logger.error('Invoice replay audit failed', 'InvoiceIdempotencyFacade');
      throw new ServiceUnavailableException('Vui lòng thử lại');
    }
  }
}
