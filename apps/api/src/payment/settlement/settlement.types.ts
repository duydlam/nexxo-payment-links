// nexxo-fp: 70669e13
import type { EntityManager } from 'typeorm';

import type { PaymentAttemptEntity, PaymentOutboxEntity } from '../entities';
import type { SettlementInvoice } from '../payment.repository';

type LockedJob = Pick<PaymentOutboxEntity, 'id' | 'kind' | 'status' | 'recoveries'>;
export type RefreshSource = 'api' | 'sweep';
export type SettlementActor = RefreshSource | 'worker' | 'recovery';
export interface LockedPayment {
  tx: EntityManager;
  actor: SettlementActor;
  invoice: SettlementInvoice;
  attempt: Pick<PaymentAttemptEntity, 'id' | 'status' | 'method' | 'timeout_at' | 'transaction_id'>;
  mock: LockedJob;
  timeout: LockedJob;
}
