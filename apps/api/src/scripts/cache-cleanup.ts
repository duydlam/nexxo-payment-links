// nexxo-fp: 20984a2d
import { setTimeout as wait } from 'node:timers/promises';
import { In, IsNull, Not, type EntityManager } from 'typeorm';

import type { CacheService } from '../cache/cache.service';
import { invoiceCacheKey, paymentCacheKey, payloadHash } from '../cache/idempotency.util';
import { publicCacheKeys } from '../invoice/cache/invoice-cache.keys';
import { InvoiceEntity } from '../invoice/invoice.entity';
import { PAYMENT_METHOD, PAYMENT_OUTCOME } from '../payment/payment.constants';
import { RequestKeyEntity } from '../persistence/request-key.entity';

export type CleanupCache = Pick<CacheService, 'purge' | 'timeoutMs'>;
export interface FixtureScope {
  merchantId: string;
  invoiceIds: string[];
  attemptIds: string[];
}

// Rejections have no attempt ID. Match only the eight possible charge payloads
// for each owned invoice, never the shared payment namespace as a whole.
function chargeDigests(invoiceId: string) {
  return Object.values(PAYMENT_METHOD).flatMap((method) =>
    Object.values(PAYMENT_OUTCOME).map((outcome) => payloadHash({ invoiceId, method, outcome })),
  );
}

export async function fixtureCacheKeys(tx: EntityManager, scope: FixtureScope) {
  const { merchantId, invoiceIds, attemptIds } = scope;
  const links = await tx.getRepository(InvoiceEntity).find({
    select: { token: true },
    where: { id: In(invoiceIds), merchantId },
  });
  if (links.length !== invoiceIds.length) throw new Error('Invalid cleanup scope');
  const decisions = await tx.getRepository(RequestKeyEntity).find({
    select: { hash: true, scope: true },
    where: [
      { scope: 'invoice:' + merchantId, result_id: In(invoiceIds) },
      { scope: 'payment', result_id: In(attemptIds) },
      {
        scope: 'payment',
        rejection: Not(IsNull()),
        payload_hash: In(invoiceIds.flatMap(chargeDigests)),
      },
    ],
  });
  return [
    ...links.flatMap((link) => publicCacheKeys(link.token)),
    ...decisions.map((d) =>
      d.scope === 'payment' ? paymentCacheKey(d.hash) : invoiceCacheKey(merchantId, d.hash),
    ),
  ];
}

export async function cleanWithCache(
  cache: CleanupCache,
  keys: string[],
  remove: () => Promise<void>,
) {
  if (!keys.length) throw new Error('No scoped keys for cache cleanup');
  await cache.purge(keys);
  await remove();
  // Recheck while rollback is still possible. A second sweep after commit
  // catches writes dispatched by a concurrent reader before deletion.
  await cache.purge(keys);
}

export async function verifyCleanup(cache: CleanupCache, keys: string[]) {
  await wait(cache.timeoutMs);
  await cache.purge(keys);
}
