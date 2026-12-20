// nexxo-fp: 76314425

import {
  idempotency,
  publicApi,
  type ChargeInput,
  type ChargeResult,
  type PublicInvoice,
} from './api';

export function getCheckoutInvoice(token: string) {
  return publicApi.get<PublicInvoice>(`/public/${token}`);
}

export function getCheckoutAttempt(token: string, reference: string) {
  return publicApi.get<ChargeResult>(`/public/${token}/attempts/${encodeURIComponent(reference)}`);
}

export function submitCheckoutCharge(token: string, input: ChargeInput, key: string) {
  return publicApi.post<ChargeResult>(`/public/${token}/charge`, input, idempotency(key));
}
