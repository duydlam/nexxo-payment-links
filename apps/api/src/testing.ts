// nexxo-fp: b0fbeaa0
import { PaymentAdmissionService } from './payment/payment-admission.service';
import { PaymentSettlementService } from './payment/payment-settlement.service';
import { PaymentRepository } from './payment/payment.repository';
import { ProviderDeliveryService } from './payment/provider-delivery.service';
import { PaymentService } from './payment/payment.service';
import type { MockProviderService } from './payment/mock-provider.service';
import type { PaymentAdmissionPool } from './payment/payment-admission-pool';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { describe } from 'vitest';
import { MerchantEntity } from './merchant/entities/merchant.entity';
import { InvoiceEntity } from './invoice/invoice.entity';
import { paymentEntities } from './payment/entities';
import { migrate } from './schema';

export const integration: ReturnType<typeof describe.skipIf> = describe.skipIf(
  process.env.INTEGRATION !== '1',
);

const connection = {
  type: 'postgres' as const,
  host: '127.0.0.1',
  port: 15489,
  username: 'nexxo_test',
  password: 'test_only',
  database: 'nexxo_test',
};

// The test cluster uses a fixed loopback port and disposable credentials.
// Never inherit application or deployment connection strings.
export async function testDb(): Promise<DataSource> {
  if (process.env.INTEGRATION !== '1') throw new Error('Integration test profile required');
  const database = 'test_' + randomUUID().replaceAll('-', '');
  const admin = await new DataSource(connection).initialize();
  try {
    await admin.query('CREATE DATABASE ' + database);
  } finally {
    await admin.destroy();
  }
  class TestDataSource extends DataSource {
    override async destroy() {
      await super.destroy();
      const maintenance = await new DataSource(connection).initialize();
      try {
        await maintenance.query('DROP DATABASE ' + database);
      } finally {
        await maintenance.destroy();
      }
    }
  }
  const db = await new TestDataSource({
    ...connection,
    database,
    entities: [MerchantEntity, InvoiceEntity, ...paymentEntities],
  }).initialize();
  try {
    await migrate(db);
    return db;
  } catch (error) {
    await db.destroy();
    throw error;
  }
}

export function testPayments(
  db: DataSource,
  provider: MockProviderService,
  pool?: PaymentAdmissionPool,
) {
  const settlement = new PaymentSettlementService(db);
  return new PaymentService(
    new PaymentAdmissionService(db, pool),
    new PaymentRepository(db),
    settlement,
    new ProviderDeliveryService(db, provider, settlement),
  );
}
