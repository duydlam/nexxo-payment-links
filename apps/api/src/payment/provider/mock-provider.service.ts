// nexxo-fp: de9ceaf3
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';

import { insertCharge, findCharge } from './mock-provider.repository';
import type { PaymentOutcome } from '../payment.types';

@Injectable()
export class MockProviderService {
  constructor(private readonly db: DataSource) {}

  async prepareCharge(attemptId: string, outcome: PaymentOutcome): Promise<void> {
    await insertCharge(this.db.manager, attemptId, outcome);
  }

  async result(
    tx: EntityManager,
    attemptId: string,
  ): Promise<{
    transactionId: string;
    outcome: PaymentOutcome;
  }> {
    const charge = await findCharge(tx, attemptId);
    if (!charge) throw new Error('Mock charge is missing');
    return { transactionId: charge.transaction_id, outcome: charge.outcome };
  }
}
