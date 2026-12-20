// nexxo-fp: 52f4b409
import type { EntityManager } from 'typeorm';

import type { PaymentOutcome } from '../payment.types';

// The provider charge commits independently of delivery and is unique per attempt.
export async function insertCharge(
  manager: EntityManager,
  attemptId: string,
  outcome: PaymentOutcome,
): Promise<void> {
  await manager.query(
    `INSERT INTO mock_charges (attempt_id, transaction_id, outcome)
       VALUES ($1, $2, $3) ON CONFLICT (attempt_id) DO NOTHING`,
    [attemptId, `mock-${attemptId}`, outcome],
  );
}

export async function findCharge(
  tx: EntityManager,
  attemptId: string,
): Promise<{ transaction_id: string; outcome: PaymentOutcome } | undefined> {
  const [charge] = await tx.query(
    'SELECT transaction_id, outcome FROM mock_charges WHERE attempt_id = $1',
    [attemptId],
  );
  return charge;
}
