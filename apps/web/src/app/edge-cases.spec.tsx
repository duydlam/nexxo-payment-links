// nexxo-fp: 7379c8a4

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from './app';
import { merchantApi, publicApi, SESSION_KEY, type PublicInvoice, type Session } from './api';
import { getPending } from './session';

const a: Session = {
  accessToken: 'token-a',
  sessionId: 'session-a',
  merchant: { id: 'a', displayName: 'An Studio', email: 'an@example.test' },
};
const b: Session = {
  accessToken: 'token-b',
  sessionId: 'session-b',
  merchant: { id: 'b', displayName: 'B Studio', email: 'b@example.test' },
};
const token = 'b'.repeat(64);
const invoice: PublicInvoice = {
  merchantName: 'An Studio',
  description: 'Thiết kế',
  amount: '125',
  currency: 'USD',
  status: 'unpaid',
  expiresAt: '2099-01-01T00:00:00.000Z',
};
const ok = (data: unknown) => ({ data }) as never;
const httpError = (status: number) =>
  Object.assign(new AxiosError('HTTP error', 'ERR_BAD_RESPONSE'), {
    response: { status, data: { message: 'Server error' } },
  });
const timeout = () => new AxiosError('timeout exceeded', 'ECONNABORTED');
const originalAdapter = publicApi.defaults.adapter;

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  window.history.replaceState({}, '', '/');
  vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  vi.spyOn(merchantApi, 'get').mockImplementation(async () => ok([]));
  vi.spyOn(merchantApi, 'post').mockResolvedValue(ok({}));
});
afterEach(() => {
  publicApi.defaults.adapter = originalAdapter;
  vi.restoreAllMocks();
});

async function openInvoice(description: string, amount: string) {
  await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
  fireEvent.click(await screen.findByRole('button', { name: 'Tạo hóa đơn' }));
  const dialog = screen.getByRole('dialog');
  fireEvent.change(within(dialog).getByLabelText('Mô tả khoản thu'), {
    target: { value: description },
  });
  fireEvent.change(within(dialog).getByLabelText('Số tiền'), { target: { value: amount } });
  await act(async () => {
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo hóa đơn' }));
    await Promise.resolve();
  });
}

function switchSession(session: Session) {
  act(() => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    window.dispatchEvent(new StorageEvent('storage', { key: SESSION_KEY }));
  });
}

describe.each([
  ['network disconnect', () => new AxiosError('Network Error', 'ERR_NETWORK')],
  ['HTTP 408', () => httpError(408)],
  ['HTTP 503', () => httpError(503)],
  ['timeout', timeout],
] as const)('%s recovery', (_label, failure) => {
  it('retries an invoice only on demand with its original key and payload after reload', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(a));
    const post = vi.mocked(merchantApi.post);
    post.mockRejectedValueOnce(failure()).mockResolvedValueOnce(ok({}));
    const view = render(<App />);
    await openInvoice('Khoản thu A', '100.00');
    await screen.findByText('Chưa xác định được kết quả tạo hóa đơn. Hãy thử gửi lại yêu cầu gốc.');
    const saved = getPending('a');
    expect(saved?.payload).toEqual({ description: 'Khoản thu A', amount: '100', currency: 'VND' });
    expect(post).toHaveBeenCalledTimes(1);
    view.unmount();
    render(<App />);
    await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
    await screen.findByRole('button', { name: 'Thử gửi lại' });
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(post).toHaveBeenCalledTimes(1);
    expect(
      (screen.getByRole('button', { name: 'Tạo hóa đơn' }) as HTMLButtonElement).disabled,
    ).toBe(true);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử gửi lại' }));
      await Promise.resolve();
    });
    await waitFor(() => expect(getPending('a')).toBeNull());
    await screen.findByText('Đã tạo hóa đơn.');
    await act(async () => {
      await Promise.resolve();
    });
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
    expect(post.mock.calls[1][2]?.headers).toMatchObject({ 'Idempotency-Key': saved?.key });
  });

  it('retries a charge only on demand with its original method, outcome and key', async () => {
    window.history.replaceState({}, '', `/pay/${token}`);
    vi.spyOn(publicApi, 'get').mockResolvedValue(ok(invoice));
    const post = vi.spyOn(publicApi, 'post');
    post.mockRejectedValueOnce(failure()).mockResolvedValueOnce(
      ok({
        reference: 'ref',
        status: 'pending',
        invoice: { ...invoice, status: 'pending' },
      }),
    );
    render(<App />);
    fireEvent.click(await screen.findByRole('radio', { name: /Bank Transfer/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Charge Fail' }));
    await screen.findByText('Mất kết nối. Chưa xác định được kết quả thanh toán.');
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(post).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Thử gửi lại' }));
    await screen.findByText('Đang xử lý');
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1][1]).toEqual({ method: 'bank', outcome: 'fail' });
    expect(post.mock.calls[1][1]).toEqual(post.mock.calls[0][1]);
    expect(post.mock.calls[1][2]?.headers).toEqual(post.mock.calls[0][2]?.headers);
  });
});

it('isolates same-key requests for A and B through late responses and session events', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(a));
  vi.spyOn(crypto, 'randomUUID').mockReturnValue('00000000-0000-4000-8000-000000000000');
  let resolveA!: (value: never) => void;
  const originalA = new Promise<never>((resolve) => {
    resolveA = resolve;
  });
  const post = vi.mocked(merchantApi.post);
  post
    .mockReturnValueOnce(originalA)
    .mockRejectedValueOnce(httpError(503))
    .mockResolvedValueOnce(ok({}));
  render(<App />);
  await openInvoice('Khoản thu A', '100');
  await waitFor(() => expect(getPending('a')).not.toBeNull());
  switchSession(b);
  await openInvoice('Khoản thu B', '200');
  await screen.findByText('Chưa xác định được kết quả tạo hóa đơn. Hãy thử gửi lại yêu cầu gốc.');
  const savedB = getPending('b');
  expect(savedB?.key).toBe(getPending('a')?.key);
  expect(savedB?.payload.description).toBe('Khoản thu B');

  act(() => {
    window.dispatchEvent(new CustomEvent('nexxo:expired', { detail: a.sessionId }));
    localStorage.setItem('nexxo.session.revoked.' + a.sessionId, '1');
    window.dispatchEvent(
      new StorageEvent('storage', { key: 'nexxo.session.revoked.' + a.sessionId }),
    );
  });
  expect(getPending('a')).toBeNull();
  expect(getPending('b')).toEqual(savedB);
  await act(async () => {
    resolveA(ok({}));
    await originalA;
  });
  expect(getPending('b')).toEqual(savedB);
  expect(JSON.parse(localStorage.getItem(SESSION_KEY) || 'null')).toEqual(b);
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Thử gửi lại' }));
    await Promise.resolve();
  });
  await waitFor(() => expect(getPending('b')).toBeNull());
  await screen.findByText('Đã tạo hóa đơn.');
  await act(async () => {
    await Promise.resolve();
  });
  expect(post).toHaveBeenCalledTimes(3);
  expect(post.mock.calls[2][1]).toEqual(savedB?.payload);
  expect(post.mock.calls[2][2]?.headers).toMatchObject({
    'Idempotency-Key': savedB?.key,
    Authorization: 'Bearer token-b',
  });
});

describe('public links', () => {
  it.each(['paid', 'cancelled', 'expired', 'pending'] as const)(
    'shows %s without allowing a new charge',
    async (status) => {
      window.history.replaceState({}, '', `/pay/${token}`);
      vi.spyOn(publicApi, 'get').mockResolvedValue(ok({ ...invoice, status }));
      const post = vi.spyOn(publicApi, 'post');
      render(<App />);
      await screen.findByText('Thiết kế');
      expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Charge Fail' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
      await waitFor(() => expect(publicApi.get).toHaveBeenCalledTimes(2));
      expect(post).not.toHaveBeenCalled();
    },
  );

  it('does not offer payment for an unpaid link past its deadline', async () => {
    window.history.replaceState({}, '', `/pay/${token}`);
    vi.spyOn(publicApi, 'get').mockResolvedValue({
      data: { ...invoice, expiresAt: '2000-01-01T00:00:00.000Z' },
      headers: { 'x-server-time': String(Date.parse('2000-01-01T00:00:01.000Z')) },
    } as never);
    render(<App />);
    await screen.findByText('Link đã hết hạn');
    expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
  });

  it('shows the generic error for a well-formed missing link', async () => {
    window.history.replaceState({}, '', `/pay/${token}`);
    vi.spyOn(publicApi, 'get').mockRejectedValue(httpError(404));
    render(<App />);
    await screen.findByText('Payment link không tồn tại hoặc không hợp lệ');
    expect(screen.queryByText('An Studio')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
  });

  it('never sends merchant authorization on public read, charge or attempt refresh', async () => {
    localStorage.setItem(SESSION_KEY, JSON.stringify(a));
    window.history.replaceState({}, '', `/pay/${token}`);
    const requests: InternalAxiosRequestConfig[] = [];
    const adapter: AxiosAdapter = async (config) => {
      requests.push(config);
      const data = config.url?.includes('/attempts/')
        ? { reference: 'ref', status: 'succeeded', invoice: { ...invoice, status: 'paid' } }
        : config.url?.endsWith('/charge')
          ? { reference: 'ref', status: 'pending', invoice: { ...invoice, status: 'pending' } }
          : invoice;
      return { config, data, status: 200, statusText: 'OK', headers: {} };
    };
    publicApi.defaults.adapter = adapter;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Charge Success' }));
    await screen.findByText('Đang xử lý');
    fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    await screen.findByText('Đã thanh toán');
    expect(requests).toHaveLength(3);
    expect(requests.every((request) => !request.headers.has('Authorization'))).toBe(true);
    expect(requests[1].headers.has('Idempotency-Key')).toBe(true);
    expect(merchantApi.get).not.toHaveBeenCalled();
  });
});

it('copies the right public URL for each invoice state, even after expiry', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(a));
  const rows = ['unpaid', 'pending', 'paid', 'expired', 'cancelled'].map((status, i) => ({
    ...invoice,
    status,
    id: String(i),
    token: String(i).repeat(64),
    description: 'Invoice ' + status,
    expiresAt: status === 'expired' ? '2020-01-01T00:00:00Z' : invoice.expiresAt,
  }));
  vi.mocked(merchantApi.get).mockImplementation(async (url) => ok(url === '/invoices' ? rows : {}));
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.create(navigator, { clipboard: { value: { writeText } } }));
  try {
    render(<App />);
    for (const row of rows) {
      const tr = (await screen.findByText(row.description)).closest('tr');
      if (!tr) throw new Error('Expected an invoice row');
      fireEvent.click(within(tr).getByRole('button', { name: 'Sao chép link' }));
      await waitFor(() =>
        expect(writeText).toHaveBeenLastCalledWith(window.location.origin + '/pay/' + row.token),
      );
    }
    expect(writeText).toHaveBeenCalledTimes(rows.length);
    expect(merchantApi.post).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});

it('restores A after expiry and B login, replaying only A with the new session', async () => {
  localStorage.setItem(SESSION_KEY, JSON.stringify(a));
  const post = vi.mocked(merchantApi.post);
  post.mockRejectedValueOnce(timeout()).mockResolvedValueOnce(ok({}));
  render(<App />);
  await openInvoice('Invoice A', '123');
  await screen.findByRole('button', { name: 'Thử gửi lại' });
  const saved = getPending(a.merchant.id);
  act(() => window.dispatchEvent(new CustomEvent('nexxo:expired', { detail: a.sessionId })));
  await screen.findByRole('heading', { name: 'Đăng nhập' });
  switchSession(b);
  await screen.findByRole('heading', { name: 'Chưa có hóa đơn' });
  expect(screen.queryByRole('button', { name: 'Thử gửi lại' })).toBeNull();
  expect((screen.getByRole('button', { name: 'Tạo hóa đơn' }) as HTMLButtonElement).disabled).toBe(
    false,
  );
  switchSession({ ...a, sessionId: 'renewed', accessToken: 'renewed' });
  fireEvent.click(await screen.findByRole('button', { name: 'Thử gửi lại' }));
  await screen.findByText('Đã tạo hóa đơn.');
  expect(post).toHaveBeenCalledTimes(2);
  expect(post.mock.calls[1][1]).toEqual(saved?.payload);
  expect(post.mock.calls[1][2]?.headers).toMatchObject({
    'Idempotency-Key': saved?.key,
    Authorization: 'Bearer renewed',
  });
  expect(getPending('a')).toBeNull();
});
