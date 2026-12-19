// nexxo-fp: 8aae282f
import { Injectable } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import type { PaymentOutcome } from './payment.types';

@Injectable()
export class MockProviderService {
  constructor(private readonly db: DataSource) {}

  async prepareCharge(attemptId: string, outcome: PaymentOutcome): Promise<void> {
    await this.db.query(
      `INSERT INTO mock_charges (attempt_id, transaction_id, outcome)
       VALUES ($1, $2, $3) ON CONFLICT (attempt_id) DO NOTHING`,
      [attemptId, `mock-${attemptId}`, outcome],
    );
  }

  async result(
    tx: EntityManager,
    attemptId: string,
  ): Promise<{
    transactionId: string;
    outcome: PaymentOutcome;
  }> {
    const [charge] = await tx.query(
      'SELECT transaction_id, outcome FROM mock_charges WHERE attempt_id = $1',
      [attemptId],
    );
    if (!charge) throw new Error('Mock charge is missing');
    return { transactionId: charge.transaction_id, outcome: charge.outcome };
  }

  async charge(attemptId: string, outcome: PaymentOutcome) {
    await this.prepareCharge(attemptId, outcome);
    return this.result(this.db.manager, attemptId);
  }
}
