// nexxo-fp: 92dff345
export const INVOICE_STATUS = {
  UNPAID: 'unpaid',
  PENDING: 'pending',
  PAID: 'paid',
  EXPIRED: 'expired',
  CANCELLED: 'cancelled',
} as const;

export const CURRENCY = { VND: 'VND', USD: 'USD' } as const;
export const MAX_DESCRIPTION_LENGTH = 255;
export const MAX_AMOUNT = '9223372036854775807';
export const INVOICE_ERROR = {
  MISSING_IDEMPOTENCY_KEY: 'Idempotency-Key là bắt buộc',
  AMOUNT_TOO_LARGE: 'Số tiền vượt giới hạn hỗ trợ',
  IDEMPOTENCY_MISMATCH: 'Idempotency key đã dùng với nội dung khác',
  NOT_FOUND: 'Không tìm thấy invoice',
  PAID: 'Invoice đã thanh toán',
  PENDING: 'Invoice đang xử lý',
  EXPIRED: 'Invoice đã hết hạn',
} as const;

export const INVOICE_REFRESH_CONCURRENCY = 4;
