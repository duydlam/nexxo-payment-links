// nexxo-fp: 41b7f11c
export const ATTEMPT_STATUS = {
  PENDING: 'pending',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;
export const PAYMENT_OUTCOME = { SUCCESS: 'success', FAIL: 'fail' } as const;
export const PAYMENT_METHOD = { CARD: 'card', BANK: 'bank', QR: 'qr', WALLET: 'wallet' } as const;
export const PAYMENT_REJECTION = {
  INVALID_LINK: 'invalid_link',
  MISSING_KEY: 'missing_key',
  KEY_MISMATCH: 'key_mismatch',
} as const;

export const ADMISSION_CAPACITY = 4;
export const ADMISSION_REGISTRATION_MS = 250;
export const BODY_READ_TIMEOUT_MS = 5_000;
export const IDLE_TRANSACTION_TIMEOUT_MS = 10_000;
export const CHARGE_STATEMENT_TIMEOUT_MS = 60_000;
export const ADMISSION_UNAVAILABLE_MESSAGE = 'Vui lòng thử lại';

export const PAYMENT_REJECTION_MESSAGES: Record<string, string> = {
  [PAYMENT_REJECTION.MISSING_KEY]: 'Idempotency-Key là bắt buộc',
  [PAYMENT_REJECTION.KEY_MISMATCH]: 'Idempotency-Key đã được dùng cho yêu cầu khác',
  pending: 'Hóa đơn đang được xử lý',
  paid: 'Hóa đơn đã được thanh toán',
  cancelled: 'Hóa đơn đã bị hủy',
  expired: 'Payment link đã hết hạn',
};

export const RECEIPT_REASON = {
  PROVIDER_RESULT: 'provider_result',
  DUPLICATE: 'duplicate_receipt',
  LATE_SUCCESS: 'Late Success',
  POTENTIAL_DUPLICATE: 'Potential Duplicate Payment',
} as const;
