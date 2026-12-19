// nexxo-fp: 1459ca01

import axios from 'axios';
import type { Currency } from './money';

export type InvoiceStatus = 'unpaid' | 'pending' | 'paid' | 'cancelled' | 'expired';
export type PaymentMethod = 'card' | 'bank' | 'qr' | 'wallet';
export type Merchant = { id: string; displayName: string; email: string };
export type Session = { accessToken: string; sessionId: string; merchant: Merchant };
export type InvoiceInput = { amount: string; currency: Currency; description: string };
export type Invoice = InvoiceInput & {
  id: string;
  token: string;
  status: InvoiceStatus;
  expiresAt: string;
  createdAt: string;
};
export type PublicInvoice = InvoiceInput & {
  merchantName: string;
  status: InvoiceStatus;
  expiresAt: string;
};
export type ChargeInput = { method: PaymentMethod; outcome: 'success' | 'fail' };
export type ChargeResult = {
  reference: string;
  status: 'pending' | 'failed' | 'succeeded';
  invoice: PublicInvoice;
};
export type Reconciliation = {
  invoiceId: string;
  attemptId: string;
  transactionId: string;
  amount: string;
  currency: Currency;
  method: PaymentMethod;
  reason: 'Late Success' | 'Potential Duplicate Payment';
  createdAt: string;
};

export const SESSION_KEY = 'nexxo.merchant.session';
const baseURL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api';
export const publicApi = axios.create({ baseURL, timeout: 15000 });
export const merchantApi = axios.create({ baseURL, timeout: 15000 });

export function readSession(): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null') as Session | null;
    return value?.accessToken && value.sessionId && value.merchant?.id ? value : null;
  } catch {
    return null;
  }
}

merchantApi.interceptors.request.use((config) => {
  const session = readSession();
  if (session && !config.headers.Authorization)
    config.headers.Authorization = `Bearer ${session.accessToken}`;
  return config;
});

merchantApi.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (
      axios.isAxiosError(error) &&
      error.response?.status === 401 &&
      !error.config?.url?.startsWith('/auth/')
    ) {
      const session = readSession();
      if (session && error.config?.headers.Authorization === `Bearer ${session.accessToken}`) {
        window.dispatchEvent(new CustomEvent('nexxo:expired', { detail: session.sessionId }));
      }
    }
    return Promise.reject(error);
  },
);

export function errorMessage(
  error: unknown,
  fallback = 'Có lỗi xảy ra. Vui lòng thử lại.',
): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.message as unknown;
    if (typeof message === 'string') return message;
    if (Array.isArray(message) && typeof message[0] === 'string') return message[0];
    if (!error.response) return 'Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối.';
  }
  return fallback;
}

export function uncertain(error: unknown): boolean {
  return (
    axios.isAxiosError(error) &&
    (!error.response || error.response.status >= 500 || error.response.status === 408)
  );
}

export function newKey(): string {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function idempotency(key: string) {
  return { headers: { 'Idempotency-Key': key } };
}

export function formatDate(date: string): string {
  const value = new Date(date);
  return Number.isNaN(value.getTime())
    ? '—'
    : new Intl.DateTimeFormat('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(value);
}

export function paymentUrl(token: string): string {
  return `${window.location.origin}/pay/${encodeURIComponent(token)}`;
}
