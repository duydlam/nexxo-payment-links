// nexxo-fp: 586a6e61
import { describe, expect, it } from 'vitest';
import { normalizeInvoiceAmount } from './invoice-creation.util';

describe('normalizeInvoiceAmount', () => {
  it('normalizes leading zeroes and enforces the bigint limit', () => {
    expect(normalizeInvoiceAmount('000100')).toEqual({ amount: '100', exceedsLimit: false });
    expect(normalizeInvoiceAmount('9223372036854775807').exceedsLimit).toBe(false);
    expect(normalizeInvoiceAmount('9223372036854775808').exceedsLimit).toBe(true);
  });
});
