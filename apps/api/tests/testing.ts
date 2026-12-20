// nexxo-fp: 3d0f8683
import { AuditEntity } from '../src/audit/audit.entity';
import { RequestKeyEntity } from '../src/persistence/request-key.entity';
import { PaymentAdmissionService } from '../src/payment/admission/payment-admission.service';
import { PaymentSettlementService } from '../src/payment/settlement/payment-settlement.service';
import { PaymentRepository } from '../src/payment/payment.repository';
import { MockProviderResultStrategy } from '../src/payment/strategy/mock-provider-result.strategy';
import { PaymentTimeoutStrategy } from '../src/payment/strategy/payment-timeout.strategy';
import { PaymentJobStrategyFactory } from '../src/payment/strategy/payment-job-strategy.factory';
import { PaymentService } from '../src/payment/payment.service';
import type { MockProviderService } from '../src/payment/provider/mock-provider.service';
import type { PaymentAdmissionPool } from '../src/payment/admission/payment-admission-pool';
import { randomUUID } from 'node:crypto';
import { DataSource } from 'typeorm';
import { describe } from 'vitest';
import { MerchantEntity } from '../src/merchant/entities/merchant.entity';
import { InvoiceEntity } from '../src/invoice/invoice.entity';
import { paymentEntities } from '../src/payment/entities';
import { migrate } from '../src/schema';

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
    entities: [AuditEntity, RequestKeyEntity, MerchantEntity, InvoiceEntity, ...paymentEntities],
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
    new PaymentAdmissionService(pool ?? db),
    new PaymentRepository(db),
    settlement,
    new PaymentJobStrategyFactory(
      new MockProviderResultStrategy(db, provider, settlement),
      new PaymentTimeoutStrategy(settlement),
    ),
  );
}
