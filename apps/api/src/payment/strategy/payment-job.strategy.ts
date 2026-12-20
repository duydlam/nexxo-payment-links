// nexxo-fp: ecd96dae
import type { PaymentJob } from '../payment.types';

export interface PaymentJobStrategy {
  execute(job: PaymentJob): Promise<void>;
}
