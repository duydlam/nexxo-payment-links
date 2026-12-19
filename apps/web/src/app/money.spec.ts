// nexxo-fp: c1ce1830

import { describe, expect, it } from 'vitest';
import { formatAmount, parseAmount } from './money';

describe('money conversion', () => {
  it.each([
    ['100.00', 'VND', '100', '100.00 VND'],
    ['1.000', 'USD', '100', '1.00 USD'],
    ['1.25', 'USD', '125', '1.25 USD'],
    ['1234.5', 'USD', '123450', '1,234.50 USD'],
    ['1.25000', 'USD', '125', '1.25 USD'],
    ['0', 'VND', '0', '0.00 VND'],
    ['92233720368547758.07', 'USD', '9223372036854775807', '92,233,720,368,547,758.07 USD'],
    ['9223372036854775807', 'VND', '9223372036854775807', '9,223,372,036,854,775,807.00 VND'],
  ] as const)('converts %s %s without rounding', (input, currency, minor, display) => {
    expect(parseAmount(input, currency)).toBe(minor);
    expect(formatAmount(minor, currency)).toBe(display);
  });

  it.each(['-1', '1e5', '1.25e2', '1.001', '1,000', '', '92233720368547758.08'])(
    'rejects invalid USD amount %s',
    (input) => {
      expect(() => parseAmount(input, 'USD')).toThrow();
    },
  );
  it('rejects fractional dong and overflow', () => {
    expect(() => parseAmount('100.01', 'VND')).toThrow();
    expect(() => parseAmount('9223372036854775808', 'VND')).toThrow();
  });
});
