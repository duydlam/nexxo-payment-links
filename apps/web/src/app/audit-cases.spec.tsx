// nexxo-fp: a619e4e2

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosAdapter, AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './app';
import {
  merchantApi,
  publicApi,
  SESSION_KEY,
  type Invoice,
  type PublicInvoice,
  type Session,
} from './api';
import { getPending, savePending } from './session';

const account: Session = {
  accessToken: 'valid-token',
  sessionId: 'session-one',
  merchant: { id: 'merchant-one', displayName: 'An Studio', email: 'an@example.test' },
};
const payToken = 'c'.repeat(64);
const pub: PublicInvoice = {
  merchantName: 'An Studio',
  description: 'Thiết kế website',
  amount: '1250',
  currency: 'USD',
  status: 'unpaid',
  expiresAt: '2099-01-01T00:00:00.000Z',
};
const invoice: Invoice = {
  id: 'invoice-123',
  token: payToken,
  description: 'Thiết kế website',
  amount: '1250',
  currency: 'USD',
  status: 'unpaid',
  expiresAt: pub.expiresAt,
  createdAt: '2026-12-19T10:00:00.000Z',
};
const ok = (data: unknown) => ({ data }) as never;
const apiError = (status: number, message = 'Từ chối thao tác') =>
  Object.assign(new AxiosError('HTTP error'), { response: { status, data: { message } } });
const previousAdapter = publicApi.defaults.adapter;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(merchantApi, 'get').mockImplementation(async (url) =>
    ok(
      url === '/auth/session'
        ? {
            merchant: account.merchant,
            sessionId: account.sessionId,
          }
        : [],
    ),
  );
  vi.spyOn(merchantApi, 'post').mockResolvedValue(ok({}));
});
afterEach(() => {
  publicApi.defaults.adapter = previousAdapter;
  vi.restoreAllMocks();
});

describe('checkout conflict and terminal recovery', () => {
  it('handles HTTP 409 by reading current invoice state and requiring a user action', async () => {
    window.history.replaceState({}, '', `/pay/${payToken}`);
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(ok(pub))
      .mockResolvedValueOnce(ok({ ...pub, status: 'pending' }));
    const post = vi
      .spyOn(publicApi, 'post')
      .mockRejectedValue(apiError(409, 'Another payment is pending'));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Success' }));
    expect(
      await screen.findByText('Yêu cầu thanh toán khác đang được xử lý. Hãy làm mới trạng thái.'),
    ).toBeTruthy();
    expect(screen.getByText('pending')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Thử gửi lại' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Charge Fail' })).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() => expect(get).toHaveBeenCalledTimes(3));
    expect(post).toHaveBeenCalledTimes(1);
  });

  it('uses the latest state after a 409 when the competing payment already finished', async () => {
    window.history.replaceState({}, '', `/pay/${payToken}`);
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(ok(pub))
      .mockResolvedValueOnce(ok({ ...pub, status: 'paid' }));
    const post = vi.spyOn(publicApi, 'post').mockRejectedValue(apiError(409));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Success' }));
    await screen.findByText('Đã thanh toán');
    expect(screen.queryByText(/đang được xử lý/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Charge Fail' })).toBeNull();
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
  });

  it('requires manual refresh when the 409 follow-up read fails', async () => {
    window.history.replaceState({}, '', `/pay/${payToken}`);
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(ok(pub))
      .mockRejectedValueOnce(apiError(503))
      .mockResolvedValueOnce(ok({ ...pub, status: 'unpaid' }));
    const post = vi.spyOn(publicApi, 'post').mockRejectedValue(apiError(409));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Success' }));
    await screen.findByRole('button', { name: 'Làm mới trạng thái' });
    expect(screen.queryByText('Link đã hủy')).toBeNull();
    expect(screen.getAllByRole('button', { name: /Làm mới/ })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: 'Charge Fail' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới trạng thái' }));
    await screen.findByRole('button', { name: 'Charge Fail' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('clears an uncertain retry after refresh discovers the invoice is paid', async () => {
    window.history.replaceState({}, '', `/pay/${payToken}`);
    const post = vi
      .spyOn(publicApi, 'post')
      .mockRejectedValue(new AxiosError('timeout', 'ECONNABORTED'));
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(ok(pub))
      .mockResolvedValueOnce(ok({ ...pub, status: 'paid' }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Fail' }));
    await screen.findByRole('button', { name: 'Thử gửi lại' });
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await screen.findByText('Đã thanh toán');
    expect(screen.queryByRole('button', { name: 'Thử gửi lại' })).toBeNull();
    expect(screen.queryByText(/Mất kết nối/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
    expect(get).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledTimes(1);
  });
});

describe('merchant invoice actions and reconciliation', () => {
  it('follows the server cursor before showing merchant totals and filters', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    const get = vi.mocked(merchantApi.get).mockImplementation(async (url, config) => {
      if (url !== '/invoices')
        return ok({ merchant: account.merchant, sessionId: account.sessionId });
      if (config?.params && 'after' in Object(config.params))
        return ok([{ ...invoice, id: 'second', description: 'Second page' }]);
      return { data: [invoice], headers: { 'x-next-cursor': 'next' } } as never;
    });
    render(<App />);
    await screen.findByText('Second page');
    expect(screen.getByText(invoice.description)).toBeTruthy();
    expect(get).toHaveBeenCalledWith(
      '/invoices',
      expect.objectContaining({ params: { after: 'next' } }),
    );
  });

  it('loads, filters and cancels eligible invoices, then refreshes the list', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    const get = vi
      .spyOn(merchantApi, 'get')
      .mockResolvedValue(ok([invoice, { ...invoice, id: 'paid-123', status: 'paid' }]));
    const post = vi
      .spyOn(merchantApi, 'post')
      .mockResolvedValue(ok({ ...invoice, status: 'cancelled' }));
    render(<App />);
    await screen.findAllByText('Thiết kế website');
    expect(screen.getAllByText('12.50 USD')).toHaveLength(2);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Trạng thái' }));
    fireEvent.click(await screen.findByRole('option', { name: 'unpaid' }));
    expect(screen.getAllByText('Thiết kế website')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Thao tác hóa đơn invoice-123' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Hủy hóa đơn' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));
    await screen.findByText('Đã hủy hóa đơn.');
    await waitFor(() => expect(post).toHaveBeenCalledWith('/invoices/invoice-123/cancel'));
    expect(get.mock.calls.filter(([url]) => url === '/invoices')).toHaveLength(2);
  });

  it('renders both reconciliation reason types as read-only rows and refreshes on demand', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    const rows = [
      {
        invoiceId: 'inv-a',
        attemptId: 'attempt-a',
        transactionId: 'txn-a',
        amount: '1250',
        currency: 'USD',
        method: 'bank',
        reason: 'Late Success',
        createdAt: '2026-12-19T10:00:00.000Z',
      },
      {
        invoiceId: 'inv-b',
        attemptId: 'attempt-b',
        transactionId: 'txn-b',
        amount: '100',
        currency: 'VND',
        method: 'wallet',
        reason: 'Potential Duplicate Payment',
        createdAt: '2026-12-19T11:00:00.000Z',
      },
    ];
    const get = vi.spyOn(merchantApi, 'get').mockImplementation(async (url) =>
      ok(
        url === '/auth/session'
          ? {
              merchant: account.merchant,
              sessionId: account.sessionId,
            }
          : rows,
      ),
    );
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: /Đối soát/ }));
    expect(await screen.findByText('Late Success')).toBeTruthy();
    expect(screen.getByText('Potential Duplicate Payment')).toBeTruthy();
    expect(screen.getByText('Bank Transfer')).toBeTruthy();
    expect(screen.getByText('E-Wallet')).toBeTruthy();
    expect(screen.getByText('12.50 USD')).toBeTruthy();
    expect(screen.getByText('100.00 VND')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Hoàn tiền|Xử lý/ })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await waitFor(() =>
      expect(get.mock.calls.filter(([url]) => url === '/reconciliations')).toHaveLength(2),
    );
  });
});

describe('API and session behavior', () => {
  it('adds the current bearer token to merchant calls and dispatches expiry only for protected 401s', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    const events: string[] = [];
    const listener = (event: Event) => events.push((event as CustomEvent<string>).detail);
    window.addEventListener('nexxo:expired', listener);
    const adapter: AxiosAdapter = async (config) => {
      expect(config.headers.get('Authorization')).toBe('Bearer valid-token');
      throw new AxiosError('unauthorized', 'ERR_BAD_REQUEST', config, undefined, {
        config,
        data: { message: 'Session revoked' },
        headers: {},
        status: 401,
        statusText: 'Unauthorized',
      });
    };
    vi.mocked(merchantApi.get).mockRestore();
    merchantApi.defaults.adapter = adapter;
    await expect(merchantApi.get('/invoices')).rejects.toBeTruthy();
    expect(events).toEqual(['session-one']);
    window.removeEventListener('nexxo:expired', listener);
  });

  it('expires only the matching session and preserves another merchant pending data', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    savePending({
      merchantId: account.merchant.id,
      sessionId: account.sessionId,
      key: 'same-key',
      payload: { description: 'Pending A', amount: '100', currency: 'VND' },
    });
    render(<App />);
    act(() => {
      window.dispatchEvent(new CustomEvent('nexxo:expired', { detail: 'old-session' }));
    });
    expect(JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')).toEqual(account);
    act(() => {
      window.dispatchEvent(new CustomEvent('nexxo:expired', { detail: account.sessionId }));
    });
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(localStorage.getItem(SESSION_KEY) === null).toBe(true);
    expect(getPending(account.merchant.id)?.key).toBe('same-key');
  });

  it('does not expose credentials or token in public client headers while a merchant session exists', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(account));
    window.history.replaceState({}, '', `/pay/${payToken}`);
    const requests: string[] = [];
    const adapter: AxiosAdapter = async (config) => {
      requests.push(
        config.headers.has('Authorization') ? String(config.headers.get('Authorization')) : '',
      );
      return { config, data: pub, status: 200, statusText: 'OK', headers: {} };
    };
    publicApi.defaults.adapter = adapter;
    render(<App />);
    await screen.findByText('Thiết kế website');
    expect(requests).toEqual(['']);
    expect(merchantApi.get).not.toHaveBeenCalled();
  });
});

it('keeps the new invoice when the initial read finishes after the post-create refresh', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(account));
  let finish!: () => void;
  const slow = new Promise<never>((resolve) => {
    finish = () => resolve(ok([]));
  });
  let reads = 0;
  vi.mocked(merchantApi.get).mockImplementation(async (url) =>
    url !== '/invoices' ? ok({}) : ++reads === 1 ? slow : ok([invoice]),
  );
  render(<App />);
  fireEvent.click(screen.getByRole('button', { name: 'Tạo hóa đơn' }));
  const form = within(screen.getByRole('dialog'));
  fireEvent.change(form.getByLabelText('Mô tả khoản thu'), {
    target: { value: invoice.description },
  });
  fireEvent.change(form.getByLabelText('Số tiền'), { target: { value: '1250' } });
  fireEvent.click(form.getByRole('button', { name: 'Tạo hóa đơn' }));
  await screen.findByText(invoice.description);
  await act(async () => {
    finish();
    await slow;
  });
  expect(screen.queryByText(invoice.description)).toBeTruthy();
});

it('accepts a supplementary character at both text limits', async () => {
  window.history.replaceState({}, '', '/register');
  vi.spyOn(publicApi, 'post').mockResolvedValue(ok(account));
  render(<App />);
  fireEvent.change(screen.getByLabelText('Tên hiển thị'), {
    target: { value: 'x'.repeat(99) + '😀' },
  });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: account.merchant.email } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: '😀'.repeat(128) } });
  fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo hóa đơn' }));
  const form = within(screen.getByRole('dialog'));
  fireEvent.change(form.getByLabelText('Mô tả khoản thu'), {
    target: { value: 'x'.repeat(254) + '😀' },
  });
  fireEvent.change(form.getByLabelText('Số tiền'), { target: { value: '1' } });
  fireEvent.click(form.getByRole('button', { name: 'Tạo hóa đơn' }));
  await screen.findByText('Đã tạo hóa đơn.');
});

it('ignores login responses after leaving the login screen', async () => {
  let finish!: () => void;
  const slow = new Promise<never>((resolve) => {
    finish = () => resolve(ok(account));
  });
  vi.spyOn(publicApi, 'post').mockReturnValue(slow);
  render(<App />);
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: account.merchant.email } });
  fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'abcdefgh' } });
  fireEvent.click(screen.getByRole('button', { name: 'Đăng nhập' }));
  expect(publicApi.post).toHaveBeenCalledOnce();
  fireEvent.click(screen.getByRole('link', { name: 'Đăng ký' }));
  await act(async () => {
    finish();
    await slow;
  });
  expect(localStorage.getItem(SESSION_KEY) === null).toBe(true);
  expect(window.location.pathname).toBe('/register');
});

it('preserves the form and sends nothing if the invoice retry key cannot be stored', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(account));
  render(<App />);
  await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
  fireEvent.click(screen.getByRole('button', { name: 'Tạo hóa đơn' }));
  const form = within(screen.getByRole('dialog'));
  fireEvent.change(form.getByLabelText('Mô tả khoản thu'), {
    target: { value: invoice.description },
  });
  fireEvent.change(form.getByLabelText('Số tiền'), { target: { value: '1250' } });
  const storage = vi.spyOn(Storage.prototype, 'setItem').mockImplementationOnce(() => {
    throw new DOMException('Full', 'QuotaExceededError');
  });
  fireEvent.click(form.getByRole('button', { name: 'Tạo hóa đơn' }));
  await form.findByText(/Không thể lưu yêu cầu/);
  expect(merchantApi.post).not.toHaveBeenCalled();
  expect(form.getByDisplayValue('1250')).toBeTruthy();
  storage.mockRestore();
  fireEvent.click(form.getByRole('button', { name: 'Tạo hóa đơn' }));
  await screen.findByText('Đã tạo hóa đơn.');
  expect(merchantApi.post).toHaveBeenCalledOnce();
});
