// nexxo-fp: 052badee
import type { PaymentSettings } from '../config/payment-settings';
import { OUTBOX_STATUS } from './outbox.constants';

export const failurePolicy = (retries: number, config: PaymentSettings) => {
  const exhausted = retries >= config.retries;
  return {
    status: exhausted ? OUTBOX_STATUS.FAILED : OUTBOX_STATUS.RETRY,
    delayMs: exhausted ? config.recoveryMs : config.backoffMs * config.backoffFactor ** retries,
  };
};
