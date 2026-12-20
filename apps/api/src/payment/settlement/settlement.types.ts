// nexxo-fp: 70669e13
import type { EntityManager } from 'typeorm';

import type { PaymentAttemptEntity, PaymentOutboxEntity } from '../entities';
import type { InvoiceRow } from '../payment.repository';

export type RefreshSource = 'api' | 'sweep';
export type SettlementActor = RefreshSource | 'worker' | 'recovery';
export interface LockedPayment {
  tx: EntityManager;
  actor: SettlementActor;
  invoice: InvoiceRow;
  attempt: PaymentAttemptEntity;
  mock: PaymentOutboxEntity;
  timeout: PaymentOutboxEntity;
}
