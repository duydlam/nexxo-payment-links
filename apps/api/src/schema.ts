// nexxo-fp: 9392cf6e
import { DataSource, type MigrationInterface, type QueryRunner } from 'typeorm';
import { lock } from './persistence/transaction-lock';

export class PaymentLinks1800000000000 implements MigrationInterface {
  async up(runner: QueryRunner) {
    await runner.query(`
 CREATE TABLE merchants (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   email text NOT NULL UNIQUE,
   display_name varchar(100) NOT NULL CHECK (btrim(display_name) <> ''),
   password_hash text NOT NULL,
   created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE TABLE invoices (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   merchant_id uuid NOT NULL REFERENCES merchants,
   token text NOT NULL UNIQUE,
   description varchar(255) NOT NULL CHECK (btrim(description) <> ''),
   amount bigint NOT NULL CHECK (amount >= 0),
   currency text NOT NULL CHECK (currency IN ('VND','USD')),
   status text NOT NULL CHECK (status IN ('unpaid','pending','paid','expired','cancelled')),
   expires_at timestamptz NOT NULL,
   created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   CHECK (amount > 0 OR status = 'paid')
 );
 CREATE INDEX merchant_invoices ON invoices (merchant_id, created_at DESC);
 CREATE INDEX unpaid_expiry ON invoices (expires_at) WHERE status = 'unpaid';
 CREATE TABLE request_keys (
   hash text PRIMARY KEY, scope text NOT NULL, payload_hash text NOT NULL,
   result_id uuid, rejection text, created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   CHECK (result_id IS NULL OR rejection IS NULL)
 );
 CREATE TABLE attempts (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   invoice_id uuid NOT NULL REFERENCES invoices,
   reference text NOT NULL UNIQUE,
   method text NOT NULL CHECK (method IN ('card','bank','qr','wallet')),
   outcome text NOT NULL CHECK (outcome IN ('success','fail')),
   status text NOT NULL CHECK (status IN ('pending','succeeded','failed')),
   created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   due_at timestamptz NOT NULL, timeout_at timestamptz NOT NULL,
   transaction_id text, finished_at timestamptz
 );
 CREATE UNIQUE INDEX one_active_or_successful_attempt ON attempts (invoice_id)
   WHERE status IN ('pending','succeeded');
 CREATE INDEX pending_timeout ON attempts (timeout_at) WHERE status='pending';
 CREATE TABLE outbox (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   attempt_id uuid NOT NULL REFERENCES attempts,
   kind text NOT NULL CHECK (kind IN ('MOCK_PROVIDER_RESULT','PAYMENT_TIMEOUT')),
   status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PROCESSING','RETRY','DONE','SKIPPED','FAILED','RECOVERED')),
   due_at timestamptz NOT NULL, claim_id uuid, locked_until timestamptz,
   retries int NOT NULL DEFAULT 0, last_error text, failed_at timestamptz,
   recoveries int NOT NULL DEFAULT 0, recover_at timestamptz,
   UNIQUE (attempt_id,kind)
 );
 CREATE INDEX claim_next ON outbox (due_at) WHERE status IN ('PENDING','RETRY','PROCESSING');
 CREATE INDEX failed_recovery ON outbox (recover_at) WHERE status='FAILED';
 CREATE TABLE mock_charges (
   attempt_id uuid PRIMARY KEY REFERENCES attempts,
   transaction_id text NOT NULL UNIQUE, outcome text NOT NULL,
   created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE TABLE receipts (
   receipt_sequence bigserial PRIMARY KEY,
   attempt_id uuid NOT NULL REFERENCES attempts,
   transaction_id text NOT NULL,
   outcome text NOT NULL CHECK (outcome IN ('success','fail')),
   received_at timestamptz NOT NULL DEFAULT clock_timestamp(), processed_at timestamptz
 );
 CREATE INDEX receipt_order ON receipts (attempt_id,received_at,receipt_sequence);
 CREATE TABLE reconciliations (
   id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
   attempt_id uuid NOT NULL REFERENCES attempts, transaction_id text NOT NULL,
   reason text NOT NULL CHECK (reason IN ('Late Success','Potential Duplicate Payment')),
   created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
   UNIQUE (attempt_id,transaction_id)
 );
 CREATE TABLE audit_events (
   id bigserial PRIMARY KEY, event text NOT NULL, invoice_id uuid, attempt_id uuid,
   merchant_id uuid, reason text, details jsonb NOT NULL DEFAULT '{}',
   created_at timestamptz NOT NULL DEFAULT clock_timestamp()
 );
 CREATE INDEX invoice_events ON audit_events (invoice_id,id);
 `);
  }
  async down() {
    throw new Error('Restore from a database backup to revert payment history');
  }
}

// Append immutable versions. Existing installations keep their migration ledger.
const migrations = [{ version: 1800000000000, migration: new PaymentLinks1800000000000() }];

// Independent API and worker processes may start concurrently. The advisory
// lock and migration run on the same physical connection, including on failure.
export async function migrate(db: DataSource) {
  const runner = db.createQueryRunner();
  await runner.connect();
  try {
    await runner.startTransaction();
    await lock(runner.manager, 'nexxo:payment-links:migrations');
    await runner.query(
      'CREATE TABLE IF NOT EXISTS payment_migrations (version bigint PRIMARY KEY, applied_at timestamptz DEFAULT now())',
    );
    for (const { version, migration } of migrations) {
      const applied = await runner.query(
        'SELECT version FROM payment_migrations WHERE version=$1',
        [version],
      );
      if (applied.length) continue;
      await migration.up(runner);
      await runner.query('INSERT INTO payment_migrations(version) VALUES ($1)', [version]);
    }
    await runner.commitTransaction();
  } catch (error) {
    if (runner.isTransactionActive) await runner.rollbackTransaction();
    throw error;
  } finally {
    await runner.release();
  }
}
