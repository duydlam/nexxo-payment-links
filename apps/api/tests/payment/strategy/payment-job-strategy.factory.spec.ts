// nexxo-fp: c3964884
import { Test } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { expect, it, vi } from 'vitest';

import { OUTBOX_KIND } from '../../../src/outbox/outbox.constants';
import { MockProviderService } from '../../../src/payment/provider/mock-provider.service';
import { PaymentSettlementService } from '../../../src/payment/settlement/payment-settlement.service';
import { MockProviderResultStrategy } from '../../../src/payment/strategy/mock-provider-result.strategy';
import { PaymentJobStrategyFactory } from '../../../src/payment/strategy/payment-job-strategy.factory';
import { PaymentTimeoutStrategy } from '../../../src/payment/strategy/payment-timeout.strategy';

const { deliveryCandidate } = vi.hoisted(() => ({ deliveryCandidate: vi.fn() }));
vi.mock('../../../src/payment/settlement/settlement.repository', () => ({ deliveryCandidate }));

async function setup() {
  const prepareCharge = vi.fn();
  const settleWorker = vi.fn();
  const transaction = vi.fn();
  const query = deliveryCandidate.mockReset();
  const moduleRef = await Test.createTestingModule({
    providers: [
      PaymentJobStrategyFactory,
      MockProviderResultStrategy,
      PaymentTimeoutStrategy,
      { provide: DataSource, useValue: { manager: {}, transaction } },
      { provide: MockProviderService, useValue: { prepareCharge } },
      { provide: PaymentSettlementService, useValue: { settleWorker } },
    ],
  }).compile();
  return {
    factory: moduleRef.get(PaymentJobStrategyFactory),
    prepareCharge,
    settleWorker,
    transaction,
    query,
  };
}

const claim = { id: 'job', attempt_id: 'attempt', claim_id: 'claim' };

it('settles timeouts without calling the provider or preparing a delivery', async () => {
  const { factory, settleWorker, prepareCharge, transaction, query } = await setup();
  const job = { ...claim, kind: OUTBOX_KIND.PAYMENT_TIMEOUT };
  await factory.getStrategy(job.kind).execute(job);
  expect(settleWorker).toHaveBeenCalledExactlyOnceWith(job);
  expect(prepareCharge).not.toHaveBeenCalled();
  expect(query).not.toHaveBeenCalled();
  expect(transaction).not.toHaveBeenCalled();
});

it('does not settle a provider job if the receipt transaction fails', async () => {
  const { factory, settleWorker, prepareCharge, transaction, query } = await setup();
  const job = { ...claim, kind: OUTBOX_KIND.MOCK_PROVIDER_RESULT };
  query.mockResolvedValue({ outcome: 'success', received: false });
  transaction.mockRejectedValue(new Error('rollback'));
  await expect(factory.getStrategy(job.kind).execute(job)).rejects.toThrow('rollback');
  expect(prepareCharge).toHaveBeenCalledExactlyOnceWith(job.attempt_id, 'success');
  expect(settleWorker).not.toHaveBeenCalled();
});

it('reuses an existing provider receipt after worker takeover', async () => {
  const { factory, settleWorker, prepareCharge, query } = await setup();
  const job = { ...claim, kind: OUTBOX_KIND.MOCK_PROVIDER_RESULT };
  query.mockResolvedValue({ outcome: 'success', received: true });
  await factory.getStrategy(job.kind).execute(job);
  expect(prepareCharge).not.toHaveBeenCalled();
  expect(settleWorker).toHaveBeenCalledExactlyOnceWith(job);
});

it('rejects an unsupported job before any provider or settlement work', async () => {
  const { factory, settleWorker, prepareCharge } = await setup();
  expect(() => factory.getStrategy('UNKNOWN')).toThrow('Unsupported payment job kind');
  expect(prepareCharge).not.toHaveBeenCalled();
  expect(settleWorker).not.toHaveBeenCalled();
});
