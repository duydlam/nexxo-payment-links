// nexxo-fp: b3cee3d2

export type Currency = 'VND' | 'USD';

const MAX_AMOUNT = 9223372036854775807n;

export function parseAmount(input: string, currency: Currency): string {
  const value = input.trim();
  if (!/^\d+(?:\.\d+)?$/.test(value)) {
    throw new Error('Nhập số tiền không âm ở dạng thông thường.');
  }
  const [whole, fraction = ''] = value.split('.');
  const precision = currency === 'USD' ? 2 : 0;
  if (/[1-9]/.test(fraction.slice(precision))) {
    throw new Error(
      currency === 'VND'
        ? 'VND không hỗ trợ phần lẻ.'
        : 'USD chỉ hỗ trợ tối đa hai chữ số thập phân.',
    );
  }
  const digits = whole + fraction.slice(0, precision).padEnd(precision, '0');
  const amount = BigInt(digits);
  if (amount > MAX_AMOUNT) throw new Error('Số tiền vượt giới hạn được hỗ trợ.');
  return amount.toString();
}

export function formatAmount(amount: string, currency: Currency): string {
  const value = BigInt(amount);
  const whole = currency === 'USD' ? value / 100n : value;
  const fraction = currency === 'USD' ? (value % 100n).toString().padStart(2, '0') : '00';
  return `${whole.toLocaleString('en-US')}.${fraction} ${currency}`;
}
