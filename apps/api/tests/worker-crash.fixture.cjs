// nexxo-fp: d2bddea1
// Runs the real claim and payment handlers in a separate OS process. Only this
// fixture pauses at the boundaries; application code has no crash hooks.
const { register } = require('@swc-node/register/register');
register({ experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true });

const { DataSource } = require('typeorm');
const { MockProviderService } = require('../src/payment/provider/mock-provider.service.ts');
const { PaymentService } = require('../src/payment/payment.service.ts');
const { OutboxRepository } = require('../src/outbox/outbox.repository.ts');
const { PaymentScan } = require('../src/outbox/payment-scan.service.ts');

async function main() {
  const [database, mode] = process.argv.slice(2);
  if (!/^test_[a-f0-9]{32}$/.test(database) || !['charge', 'receipt', 'takeover'].includes(mode)) {
    throw new Error('Invalid worker fixture arguments');
  }
  const db = await new DataSource({
    type: 'postgres',
    host: '127.0.0.1',
    port: 15489,
    username: 'nexxo_test',
    password: 'test_only',
    database,
    entities: [
      require('../src/audit/audit.entity.ts').AuditEntity,
      require('../src/persistence/request-key.entity.ts').RequestKeyEntity,
      require('../src/merchant/entities/merchant.entity.ts').MerchantEntity,
      require('../src/invoice/invoice.entity.ts').InvoiceEntity,
      ...require('../src/payment/entities/index.ts').paymentEntities,
    ],
  }).initialize();
  let job;
  let prepareCalls = 0;
  let resultCalled = false;
  const pause = async (stage) => {
    const resume = new Promise((resolve) => process.once('message', resolve));
    process.send({ stage, job, pid: process.pid });
    await resume;
  };
  class ObservedProvider extends MockProviderService {
    async prepareCharge(...args) {
      prepareCalls++;
      await super.prepareCharge(...args);
      if (mode === 'charge') await pause('charged');
    }

    async result(...args) {
      const result = await super.result(...args);
      resultCalled = true;
      return result;
    }
  }
  const {
    PaymentSettlementService,
  } = require('../src/payment/settlement/payment-settlement.service.ts');
  const {
    PaymentAdmissionService,
  } = require('../src/payment/admission/payment-admission.service.ts');
  const { PaymentRepository } = require('../src/payment/payment.repository.ts');
  const {
    MockProviderResultStrategy,
  } = require('../src/payment/strategy/mock-provider-result.strategy.ts');
  const { PaymentTimeoutStrategy } = require('../src/payment/strategy/payment-timeout.strategy.ts');
  const {
    PaymentJobStrategyFactory,
  } = require('../src/payment/strategy/payment-job-strategy.factory.ts');
  const settlement = new PaymentSettlementService(db);
  const payments = new PaymentService(
    new PaymentAdmissionService(db),
    new PaymentRepository(db),
    settlement,
    new PaymentJobStrategyFactory(
      new MockProviderResultStrategy(db, new ObservedProvider(db), settlement),
      new PaymentTimeoutStrategy(settlement),
    ),
  );
  const scan = new PaymentScan(new OutboxRepository(db), payments);
  try {
    [job] = await scan.claim();
    if (!job || job.kind !== 'MOCK_PROVIDER_RESULT') throw new Error('Expected provider claim');
    if (mode === 'receipt') {
      const transaction = db.transaction.bind(db);
      db.transaction = async (...args) => {
        const result = await transaction(...args);
        // The receipt transaction has committed before the handler can settle.
        if (resultCalled) await pause('receipted');
        return result;
      };
    }
    if (mode === 'takeover') {
      const resume = new Promise((resolve) => process.once('message', resolve));
      process.send({ stage: 'claimed', job, pid: process.pid });
      await resume;
    }
    await payments.handle(job);
    process.send({ stage: 'done', prepareCalls });
  } finally {
    await db.destroy();
    process.disconnect();
  }
}

main().catch(() => {
  // Avoid printing connection options or request data on failure.
  process.exitCode = 1;
  if (process.connected) process.disconnect();
});
