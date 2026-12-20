// nexxo-fp: 0d4e114e
export const OUTBOX_STATUS = {
  PENDING: 'PENDING',
  PROCESSING: 'PROCESSING',
  RETRY: 'RETRY',
  FAILED: 'FAILED',
  DONE: 'DONE',
  SKIPPED: 'SKIPPED',
  RECOVERED: 'RECOVERED',
} as const;
export const OUTBOX_KIND = {
  PAYMENT_TIMEOUT: 'PAYMENT_TIMEOUT',
  MOCK_PROVIDER_RESULT: 'MOCK_PROVIDER_RESULT',
} as const;

export const CLAIM_BATCH_SIZE = 16;
export const SWEEP_BATCH_SIZE = 100;
export const PAYMENT_JOB_CONCURRENCY = 4;
export const PAYMENT_QUEUE = 'payments';
export const PAYMENT_SCAN_JOB = 'scan';
export const SCAN_HISTORY_LIMIT = 20;
export const SCAN_CONCURRENCY = 1;
