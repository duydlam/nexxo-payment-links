// nexxo-fp: 52f4b409
import type { EntityManager } from 'typeorm';

import { MockChargeEntity } from '../entities';
import type { PaymentOutcome } from '../payment.types';

// The provider charge commits independently of delivery and is unique per attempt.
export const insertCharge = async (
  manager: EntityManager,
  attemptId: string,
  outcome: PaymentOutcome,
): Promise<void> => {
  await manager
    .getRepository(MockChargeEntity)
    .createQueryBuilder()
    .insert()
    .values({ attempt_id: attemptId, transaction_id: `mock-${attemptId}`, outcome })
    .orIgnore()
    .updateEntity(false)
    .execute();
};

export const findCharge = (tx: EntityManager, attemptId: string) =>
  tx
    .getRepository(MockChargeEntity)
    .findOne({ select: { transaction_id: true, outcome: true }, where: { attempt_id: attemptId } });
