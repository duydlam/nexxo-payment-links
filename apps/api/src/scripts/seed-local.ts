// nexxo-fp: e6fe7f02
import { hash } from '@node-rs/argon2';
import { randomUUID } from 'node:crypto';
import type { DataSource, EntityManager } from 'typeorm';

import {
  cleanWithCache,
  fixtureCacheKeys,
  verifyCleanup,
  type CleanupCache,
} from './cache-cleanup';
import { audit } from '../audit/audit.repository';
import { createPublicToken } from '../invoice/public-token.util';
import { lock } from '../persistence/transaction-lock';

const email = 'seed@example.test';
const password = 'Nexxo-local-seed-2026!';
const markerEvent = 'LOCAL_SEED_MARKER';

interface SeedMarker {
  id: string;
  merchant_id: string;
  details: {
    version: number;
    invoiceIds: string[];
    attemptIds: string[];
    reconciliationIds: string[];
  };
}

// Run manually against a local database. A marker records exactly which rows
// this script owns, so an existing account or unrelated data is never removed.
export async function seed(db: DataSource, clean: boolean, cache: CleanupCache): Promise<void> {
  let keys: string[] = [];
  await db.transaction(async (tx) => {
    await lock(tx, 'nexxo:local-seed');

    const marker = await findMarker(tx);
    if (clean) {
      if (!marker?.details.invoiceIds.length) return;
      await verifyOwnership(tx, marker);
      keys = await fixtureCacheKeys(tx, { merchantId: marker.merchant_id, ...marker.details });
      await cleanWithCache(cache, keys, () => removeFixtures(tx, marker));
      return;
    }
    if (marker?.details.invoiceIds.length) {
      await verifyFixtures(tx, marker);
      return;
    }
    await createFixtures(tx, marker);
  });
  if (keys.length) await verifyCleanup(cache, keys);
}

async function findMarker(tx: EntityManager): Promise<SeedMarker | undefined> {
  const markers: SeedMarker[] = await tx.query(
    "SELECT id, merchant_id, details FROM audit_events WHERE event=$1 AND details->>'version'='1'",
    [markerEvent],
  );
  if (markers.length > 1) throw new Error('Multiple local seed markers');
  const marker = markers[0];
  if (
    marker &&
    (!Array.isArray(marker.details.invoiceIds) ||
      !Array.isArray(marker.details.attemptIds) ||
      !Array.isArray(marker.details.reconciliationIds))
  ) {
    throw new Error('Invalid local seed marker');
  }
  return marker;
}

async function removeFixtures(tx: EntityManager, marker: SeedMarker): Promise<void> {
  const { invoiceIds, attemptIds, reconciliationIds } = marker.details;
  if (invoiceIds.length) {
    // Foreign keys prevent removal if additional, non-seed records reference these rows.
    await tx.query('DELETE FROM reconciliations WHERE id=ANY($1::uuid[])', [reconciliationIds]);
    await tx.query('DELETE FROM attempts WHERE id=ANY($1::uuid[])', [attemptIds]);
    await tx.query('DELETE FROM invoices WHERE id=ANY($1::uuid[])', [invoiceIds]);
  }
  const [{ hasInvoices }]: { hasInvoices: boolean }[] = await tx.query(
    'SELECT EXISTS(SELECT 1 FROM invoices WHERE merchant_id=$1) AS "hasInvoices"',
    [marker.merchant_id],
  );
  if (hasInvoices) {
    await tx.query('UPDATE audit_events SET details=$2 WHERE id=$1', [
      marker.id,
      { version: 1, invoiceIds: [], attemptIds: [], reconciliationIds: [] },
    ]);
  } else {
    await tx.query('DELETE FROM audit_events WHERE id=$1', [marker.id]);
    await tx.query('DELETE FROM merchants WHERE id=$1', [marker.merchant_id]);
  }
}

async function verifyOwnership(tx: EntityManager, marker: SeedMarker): Promise<void> {
  const { invoiceIds, attemptIds, reconciliationIds } = marker.details;
  const owned: { id: string }[] = await tx.query(
    'SELECT id FROM invoices WHERE id=ANY($1::uuid[]) AND merchant_id=$2 FOR UPDATE',
    [invoiceIds, marker.merchant_id],
  );
  if (owned.length !== invoiceIds.length) throw new Error('Local seed invoices changed');
  const attempts: { id: string }[] = await tx.query(
    'SELECT id FROM attempts WHERE id=ANY($1::uuid[]) AND invoice_id=ANY($2::uuid[])',
    [attemptIds, invoiceIds],
  );
  if (attempts.length !== attemptIds.length) throw new Error('Local seed attempts changed');
  const reconciliations: { id: string }[] = await tx.query(
    'SELECT id FROM reconciliations WHERE id=ANY($1::uuid[]) AND attempt_id=ANY($2::uuid[])',
    [reconciliationIds, attemptIds],
  );
  if (reconciliations.length !== reconciliationIds.length)
    throw new Error('Local seed reconciliations changed');
}

async function verifyFixtures(tx: EntityManager, marker: SeedMarker): Promise<void> {
  const [{ count }]: { count: string }[] = await tx.query(
    'SELECT count(*) FROM invoices WHERE id=ANY($1::uuid[]) AND merchant_id=$2',
    [marker.details.invoiceIds, marker.merchant_id],
  );
  if (Number(count) !== marker.details.invoiceIds.length)
    throw new Error('Local seed invoices changed');
}

async function createFixtures(tx: EntityManager, marker?: SeedMarker): Promise<void> {
  let merchantId = marker?.merchant_id;
  if (!merchantId) {
    const existing = await tx.query('SELECT id FROM merchants WHERE email=$1', [email]);
    if (existing.length) throw new Error('Local seed email is already in use');
    const rows: { id: string }[] = await tx.query(
      'INSERT INTO merchants (email,display_name,password_hash) VALUES ($1,$2,$3) RETURNING id',
      [email, 'Nexxo Local Seed', await hash(password)],
    );
    merchantId = rows[0].id;
  }
  const invoiceIds = [randomUUID(), randomUUID()];
  const attemptIds = [randomUUID(), randomUUID()];
  const reconciliationIds = [randomUUID(), randomUUID()];

  await createInvoices(tx, merchantId, invoiceIds);
  await createAttempts(tx, invoiceIds, attemptIds);
  await createReconciliations(tx, attemptIds, reconciliationIds);
  const details = { version: 1, invoiceIds, attemptIds, reconciliationIds };
  if (marker) {
    await tx.query('UPDATE audit_events SET details=$2 WHERE id=$1', [marker.id, details]);
  } else {
    await audit(tx, markerEvent, { merchantId, details });
  }
}

async function createInvoices(
  tx: EntityManager,
  merchantId: string,
  invoiceIds: string[],
): Promise<void> {
  await tx.query(
    `INSERT INTO invoices (id,merchant_id,token,description,amount,currency,status,expires_at)
       VALUES ($1,$2,$3,$4,125000,'VND','expired',clock_timestamp()-interval '1 hour'),
              ($5,$2,$6,$7,1499,'USD','paid',clock_timestamp()+interval '1 hour')`,
    [
      invoiceIds[0],
      merchantId,
      createPublicToken(),
      'Local late success',
      invoiceIds[1],
      createPublicToken(),
      'Local duplicate payment',
    ],
  );
}

async function createAttempts(
  tx: EntityManager,
  invoiceIds: string[],
  attemptIds: string[],
): Promise<void> {
  await tx.query(
    `INSERT INTO attempts (id,invoice_id,reference,method,outcome,status,created_at,due_at,timeout_at,transaction_id,finished_at)
       VALUES ($1,$2,$3,'bank','success','failed',clock_timestamp()-interval '2 hours',
               clock_timestamp()-interval '2 hours',clock_timestamp()-interval '2 hours',NULL,clock_timestamp()-interval '2 hours'),
              ($4,$5,$6,'card','success','succeeded',clock_timestamp()-interval '1 hour',
               clock_timestamp()-interval '1 hour',clock_timestamp()-interval '1 hour',$7,clock_timestamp()-interval '1 hour')`,
    [
      attemptIds[0],
      invoiceIds[0],
      randomUUID(),
      attemptIds[1],
      invoiceIds[1],
      randomUUID(),
      'local-primary-' + randomUUID(),
    ],
  );
}

async function createReconciliations(
  tx: EntityManager,
  attemptIds: string[],
  reconciliationIds: string[],
): Promise<void> {
  await tx.query(
    `INSERT INTO reconciliations (id,attempt_id,transaction_id,reason)
       VALUES ($1,$2,$3,'Late Success'),($4,$5,$6,'Potential Duplicate Payment')`,
    [
      reconciliationIds[0],
      attemptIds[0],
      'local-late-' + randomUUID(),
      reconciliationIds[1],
      attemptIds[1],
      'local-duplicate-' + randomUUID(),
    ],
  );
}
