// nexxo-fp: 828d1d9f
import { MAX_AMOUNT } from './invoice.constants';

export type NormalizedAmount = { amount: string; exceedsLimit: boolean };

export function normalizeInvoiceAmount(input: string): NormalizedAmount {
  const digits = input.replace(/^0+(?=\d)/, '');
  const exceedsLimit =
    digits.length > MAX_AMOUNT.length ||
    (digits.length === MAX_AMOUNT.length && digits > MAX_AMOUNT);
  return { amount: exceedsLimit ? digits : BigInt(digits).toString(), exceedsLimit };
}
