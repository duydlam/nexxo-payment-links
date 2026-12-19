// nexxo-fp: 62984933

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './app';
import { merchantApi, publicApi, SESSION_KEY, type PublicInvoice, type Session } from './api';
import { getPending, savePending } from './session';

const merchantA: Session = {
  accessToken: 'token-a',
  sessionId: 'session-a',
  merchant: { id: 'a', displayName: 'An Studio', email: 'an@example.test' },
};
const merchantB: Session = {
  accessToken: 'token-b',
  sessionId: 'session-b',
  merchant: { id: 'b', displayName: 'B Studio', email: 'b@example.test' },
};
const token = 'a'.repeat(64);
const invoice: PublicInvoice = {
  merchantName: 'An Studio',
  description: 'Thiết kế',
  amount: '125',
  currency: 'USD',
  status: 'unpaid',
  expiresAt: '2099-01-01T00:00:00.000Z',
};
const ok = (data: unknown) => ({ data }) as never;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(merchantApi, 'get').mockImplementation(async (url) =>
    ok(
      url === '/auth/session'
        ? { merchant: merchantA.merchant, sessionId: merchantA.sessionId }
        : [],
    ),
  );
  vi.spyOn(merchantApi, 'post').mockResolvedValue(ok({ ok: true }));
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('merchant workspace', () => {
  it('validates registration and signs in through the public client', async () => {
    vi.spyOn(publicApi, 'post').mockResolvedValue(ok(merchantA));
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Đăng ký' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(screen.getByText('Nhập tên từ 1 đến 100 ký tự.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Tên hiển thị'), { target: { value: 'An Studio' } });
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'an@example.test' } });
    fireEvent.change(screen.getByLabelText('Mật khẩu'), { target: { value: 'password123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo tài khoản' }));
    expect(await screen.findByRole('heading', { name: 'Hóa đơn thanh toán' })).toBeTruthy();
    expect(publicApi.post).toHaveBeenCalledWith('/auth/register', {
      displayName: 'An Studio',
      email: 'an@example.test',
      password: 'password123',
    });
    expect(JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')).toEqual(merchantA);
  });

  it('keeps one uncertain create per merchant and retries the original payload and key manually', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(merchantA));
    const post = vi.mocked(merchantApi.post);
    post
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValueOnce(ok({}));
    const view = render(<App />);
    await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
    fireEvent.click(screen.getByRole('button', { name: 'Tạo hóa đơn' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Mô tả khoản thu'), {
      target: { value: 'Thiết kế' },
    });
    fireEvent.change(within(dialog).getByLabelText('Số tiền'), { target: { value: '100.00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo hóa đơn' }));
    await screen.findByRole('button', { name: 'Thử gửi lại' });
    const saved = getPending('a');
    expect(saved?.payload).toEqual({ description: 'Thiết kế', amount: '100', currency: 'VND' });
    expect(post).toHaveBeenCalledTimes(1);
    view.unmount();

    localStorage.setItem(SESSION_KEY, JSON.stringify(merchantB));
    const next = render(<App />);
    await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
    expect(screen.queryByRole('button', { name: 'Thử gửi lại' })).toBeNull();
    expect(
      (screen.getByRole('button', { name: 'Tạo hóa đơn' }) as HTMLButtonElement).disabled,
    ).toBe(false);
    next.unmount();

    localStorage.setItem(SESSION_KEY, JSON.stringify({ ...merchantA, sessionId: 'new-session-a' }));
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Thử gửi lại' }));
    await waitFor(() => expect(getPending('a')).toBeNull());
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual(saved?.payload);
    expect(post.mock.calls[1][2]?.headers).toMatchObject({ 'Idempotency-Key': saved?.key });
  });

  it('removes only the logged-out session pending request', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(merchantA));
    savePending({
      merchantId: 'a',
      sessionId: 'session-a',
      key: 'a-key',
      payload: { amount: '1', currency: 'VND', description: 'A' },
    });
    savePending({
      merchantId: 'b',
      sessionId: 'session-b',
      key: 'b-key',
      payload: { amount: '1', currency: 'VND', description: 'B' },
    });
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: /An Studio/ }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Đăng xuất' }));
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(getPending('a')).toBeNull();
    expect(getPending('b')?.key).toBe('b-key');
    expect(merchantApi.post).toHaveBeenCalledWith('/auth/logout', undefined, {
      headers: { Authorization: 'Bearer token-a' },
    });
  });
});

describe('public checkout', () => {
  it('only reports a failed charge on manual refresh in the sending tab', async () => {
    window.history.replaceState({}, '', `/pay/${token}`);
    localStorage.setItem(SESSION_KEY, JSON.stringify(merchantA));
    vi.spyOn(publicApi, 'get').mockImplementation(async (url) =>
      ok(url.includes('/attempts/') ? { reference: 'ref', status: 'failed', invoice } : invoice),
    );
    vi.spyOn(publicApi, 'post').mockResolvedValue(
      ok({
        reference: 'ref',
        status: 'pending',
        invoice: { ...invoice, status: 'pending' },
      }),
    );
    const view = render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Fail' }));
    await screen.findByText('Đang xử lý');
    expect(screen.queryByText(/Thanh toán thất bại/)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
    expect(publicApi.get).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await screen.findByText(/Thanh toán thất bại/);
    expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
    expect(publicApi.post).toHaveBeenCalledTimes(1);
    expect(merchantApi.get).not.toHaveBeenCalled();
    view.unmount();
    render(<App />);
    await screen.findByRole('button', { name: 'Charge Success' });
    expect(screen.queryByText(/Thanh toán thất bại/)).toBeNull();
  });

  it('resends an uncertain charge with the same key and payload, and shows paid over old failure', async () => {
    window.history.replaceState({}, '', `/pay/${token}`);
    vi.spyOn(publicApi, 'get').mockResolvedValue(ok(invoice));
    const post = vi.spyOn(publicApi, 'post');
    post
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValueOnce(
        ok({
          reference: 'ref',
          status: 'failed',
          invoice: { ...invoice, status: 'paid' },
        }),
      );
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Fail' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Thử gửi lại' }));
    await screen.findByText('Đã thanh toán');
    expect(screen.queryByText(/Thanh toán thất bại/)).toBeNull();
    expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
    expect(post.mock.calls[1][2]?.headers).toEqual(post.mock.calls[0][2]?.headers);
  });

  it('shows the same generic message for malformed links', async () => {
    window.history.replaceState({}, '', '/pay/bad');
    const get = vi.spyOn(publicApi, 'get');
    render(<App />);
    expect(await screen.findByText('Payment link không tồn tại hoặc không hợp lệ')).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
  });
});
