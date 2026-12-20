// nexxo-fp: 34472912
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { cacheSettings } from '../../cache/cache-settings';
import { CacheService } from '../../cache/cache.service';
import { CURRENCY, INVOICE_STATUS, MAX_AMOUNT, MAX_DESCRIPTION_LENGTH } from '../invoice.constants';
import type { Invoice } from '../invoice.types';
import { publicCacheKeys } from './invoice-cache.keys';

export type PublicPaymentLinkSnapshot = Pick<
  Invoice,
  'description' | 'amount' | 'currency' | 'expiresAt'
> & { merchantName: string };

export type PublicPaymentLink = PublicPaymentLinkSnapshot & Pick<Invoice, 'status'>;

type CacheRead =
  | { kind: 'terminal'; invoice: PublicPaymentLink }
  | { kind: 'immutable'; snapshot: PublicPaymentLinkSnapshot }
  | { kind: 'negative' }
  | { kind: 'miss' };

const CACHE_TYPE = 'public-payment-link';
const snapshotFields = ['merchantName', 'description', 'amount', 'currency', 'expiresAt'];
const terminalStatuses = [INVOICE_STATUS.PAID, INVOICE_STATUS.CANCELLED, INVOICE_STATUS.EXPIRED];

function terminal(status: Invoice['status']): boolean {
  return terminalStatuses.some((value) => value === status);
}

function label(value: unknown, limit: number): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    !value.includes('\0') &&
    !/\p{Cs}/u.test(value) &&
    Array.from(value).length <= limit
  );
}

function parseSnapshot(
  value: unknown,
  isTerminal: boolean,
): PublicPaymentLink | PublicPaymentLinkSnapshot | undefined {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return;
  const row = value as Record<string, unknown>;
  const fields = isTerminal ? [...snapshotFields, 'status'] : snapshotFields;
  if (Object.keys(row).length !== fields.length || !fields.every((key) => Object.hasOwn(row, key)))
    return;
  if (
    !label(row.merchantName, 100) ||
    !label(row.description, MAX_DESCRIPTION_LENGTH) ||
    typeof row.amount !== 'string' ||
    !/^(0|[1-9]\d*)$/.test(row.amount) ||
    row.amount.length > MAX_AMOUNT.length ||
    (row.amount.length === MAX_AMOUNT.length && row.amount > MAX_AMOUNT) ||
    (row.currency !== CURRENCY.VND && row.currency !== CURRENCY.USD) ||
    typeof row.expiresAt !== 'string'
  )
    return;
  const expiresAt = new Date(row.expiresAt);
  if (!Number.isFinite(expiresAt.getTime()) || expiresAt.toISOString() !== row.expiresAt) return;
  const snapshot: PublicPaymentLinkSnapshot = {
    merchantName: row.merchantName,
    description: row.description,
    amount: row.amount,
    currency: row.currency,
    expiresAt,
  };
  if (!isTerminal) return snapshot;
  if (
    row.status !== INVOICE_STATUS.PAID &&
    row.status !== INVOICE_STATUS.CANCELLED &&
    row.status !== INVOICE_STATUS.EXPIRED
  )
    return;
  return { ...snapshot, status: row.status };
}

function parse(raw: string, isTerminal: boolean) {
  try {
    return parseSnapshot(JSON.parse(raw) as unknown, isTerminal);
  } catch {
    return undefined;
  }
}

@Injectable()
export class PublicPaymentLinkCacheService {
  private readonly logger = new Logger(PublicPaymentLinkCacheService.name);
  private readonly ttl: ReturnType<typeof cacheSettings>;

  constructor(
    private readonly cache: CacheService,
    config: ConfigService,
  ) {
    this.ttl = cacheSettings(config);
  }

  async read(token: string): Promise<CacheRead> {
    const keys = publicCacheKeys(token);
    const [terminalRaw, immutableRaw, negativeRaw] = await this.cache.mget(CACHE_TYPE, keys);
    if (terminalRaw !== null) {
      const invoice = parse(terminalRaw, true);
      if (invoice) return { kind: 'terminal', invoice: invoice as PublicPaymentLink };
      await this.invalid(keys[0]);
      return { kind: 'miss' };
    }
    if (immutableRaw !== null) {
      const snapshot = parse(immutableRaw, false);
      if (snapshot) return { kind: 'immutable', snapshot };
      await this.invalid(keys[1]);
      return { kind: 'miss' };
    }
    if (negativeRaw === '1') return { kind: 'negative' };
    if (negativeRaw !== null) await this.invalid(keys[2]);
    return { kind: 'miss' };
  }

  private invalid(key: string): Promise<void> {
    this.logger.warn('Invalid public payment link cache entry');
    return this.cache.evict(CACHE_TYPE, key);
  }

  remember(token: string, invoice: PublicPaymentLink): void {
    const keys = publicCacheKeys(token);
    if (terminal(invoice.status)) {
      this.cache.set(CACHE_TYPE, keys[0], JSON.stringify(invoice), this.ttl.publicTtl);
      return;
    }
    const { merchantName, description, amount, currency, expiresAt } = invoice;
    this.cache.set(
      CACHE_TYPE,
      keys[1],
      JSON.stringify({ merchantName, description, amount, currency, expiresAt }),
      this.ttl.publicTtl,
    );
  }

  rememberMissing(token: string): void {
    this.cache.set(CACHE_TYPE, publicCacheKeys(token)[2], '1', this.ttl.negativeTtl);
  }

  evictImmutable(token: string): Promise<void> {
    return this.cache.evict(CACHE_TYPE, publicCacheKeys(token)[1]);
  }
}
