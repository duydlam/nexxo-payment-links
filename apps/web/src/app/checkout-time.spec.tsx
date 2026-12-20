// nexxo-fp: 6cdddbda

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { AxiosError } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { publicApi, type PublicInvoice } from './api';
import { Checkout } from './checkout';

const token = 'a'.repeat(64);
const serverTime = Date.parse('2025-06-01T12:00:00.000Z');
const invoice: PublicInvoice = {
  merchantName: 'An Studio',
  description: 'Design',
  amount: '125',
  currency: 'USD',
  status: 'unpaid',
  expiresAt: new Date(serverTime + 10_000).toISOString(),
};
const response = (data: unknown, time: number | string = serverTime) =>
  ({ data, headers: { 'x-server-time': String(time) } }) as never;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'performance', 'setTimeout', 'clearTimeout'] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

async function openCheckout() {
  await act(async () => {
    render(<Checkout token={token} />);
  });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

describe('checkout expiry', () => {
  it.each(['2000-01-01T00:00:00Z', '2040-01-01T00:00:00Z'])(
    'uses server time when the device clock starts at %s',
    async (deviceTime) => {
      vi.setSystemTime(new Date(deviceTime));
      const get = vi
        .spyOn(publicApi, 'get')
        .mockResolvedValueOnce(response(invoice))
        .mockResolvedValueOnce(response({ ...invoice, status: 'expired' }, serverTime + 10_000));
      const post = vi.spyOn(publicApi, 'post');
      await openCheckout();
      expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
      advance(9_999);
      expect(screen.getByRole('button', { name: 'Charge Fail' })).toBeTruthy();
      advance(1);
      expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
      expect(screen.queryByRole('button', { name: 'Charge Success' })).toBeNull();
      expect(get).toHaveBeenCalledTimes(1);
      expect(post).not.toHaveBeenCalled();
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
      });
      expect(get).toHaveBeenCalledTimes(2);
      expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
    },
  );

  it('ignores wall-clock changes after loading', async () => {
    vi.spyOn(publicApi, 'get').mockResolvedValue(response(invoice));
    await openCheckout();
    act(() => vi.setSystemTime(new Date('2090-01-01T00:00:00Z')));
    expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
    advance(5_000);
    act(() => vi.setSystemTime(new Date('1990-01-01T00:00:00Z')));
    advance(5_000);
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
  });

  it('trusts the server status when the time sample is absent or malformed', async () => {
    vi.setSystemTime(new Date('2040-01-01T00:00:00Z'));
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce({ data: invoice } as never)
      .mockResolvedValueOnce(response(invoice, 'invalid'))
      .mockResolvedValueOnce(response({ ...invoice, status: 'expired' }));
    await openCheckout();
    advance(20_000);
    expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    });
    advance(20_000);
    expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    });
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('keeps a pending attempt pending past link expiry and refreshes only on demand', async () => {
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(response(invoice))
      .mockResolvedValueOnce(
        response(
          { reference: 'ref', status: 'succeeded', invoice: { ...invoice, status: 'paid' } },
          serverTime + 15_000,
        ),
      );
    vi.spyOn(publicApi, 'post').mockResolvedValue(
      response({ reference: 'ref', status: 'pending', invoice: { ...invoice, status: 'pending' } }),
    );
    await openCheckout();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Charge Success' }));
    });
    advance(20_000);
    expect(screen.getByText('Đang xử lý')).toBeTruthy();
    expect(screen.queryByText('Link đã hết hạn')).toBeNull();
    expect(get).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    });
    expect(get).toHaveBeenLastCalledWith(`/public/${token}/attempts/ref`);
    expect(screen.getByText('Đã thanh toán')).toBeTruthy();
  });

  it('allows an uncertain charge to be resent with its original key after expiry', async () => {
    const get = vi.spyOn(publicApi, 'get').mockResolvedValue(response(invoice));
    const post = vi
      .spyOn(publicApi, 'post')
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValueOnce(
        response(
          { reference: 'ref', status: 'pending', invoice: { ...invoice, status: 'pending' } },
          serverTime + 15_000,
        ),
      );
    await openCheckout();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Charge Fail' }));
    });
    advance(15_000);
    expect(screen.getByRole('button', { name: 'Thử gửi lại' })).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử gửi lại' }));
    });
    expect(post).toHaveBeenCalledTimes(2);
    expect(post.mock.calls[1]).toEqual(post.mock.calls[0]);
    expect(screen.getByText('Đang xử lý')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
  });

  it('retains the elapsed state if manual refresh fails, and accepts later server state', async () => {
    const get = vi
      .spyOn(publicApi, 'get')
      .mockResolvedValueOnce(response(invoice))
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValueOnce(response({ ...invoice, status: 'paid' }, serverTime + 15_000));
    await openCheckout();
    advance(10_000);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    });
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
    expect(screen.getByText(/Không thể kết nối/)).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Làm mới' }));
    });
    expect(screen.getByText('Đã thanh toán')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(3);
  });

  it('rechecks a delayed timer before accepting a click', async () => {
    vi.spyOn(publicApi, 'get').mockResolvedValue(response(invoice));
    const post = vi.spyOn(publicApi, 'post');
    await openCheckout();
    vi.spyOn(performance, 'now').mockReturnValue(10_001);
    fireEvent.click(screen.getByRole('button', { name: 'Charge Success' }));
    expect(post).not.toHaveBeenCalled();
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
  });

  it('rechecks on focus and cleans up the timer when unmounted', async () => {
    vi.spyOn(publicApi, 'get').mockResolvedValue(response(invoice));
    await openCheckout();
    vi.spyOn(performance, 'now').mockReturnValue(10_001);
    act(() => window.dispatchEvent(new Event('focus')));
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('schedules long deadlines without overflowing the browser timeout limit', async () => {
    const maxTimeout = 2_147_483_647;
    const longInvoice = {
      ...invoice,
      expiresAt: new Date(serverTime + maxTimeout + 5_000).toISOString(),
    };
    const get = vi.spyOn(publicApi, 'get').mockResolvedValue(response(longInvoice));
    await openCheckout();
    advance(maxTimeout);
    expect(screen.getByRole('button', { name: 'Charge Success' })).toBeTruthy();
    advance(5_000);
    expect(screen.getByText('Link đã hết hạn')).toBeTruthy();
    expect(get).toHaveBeenCalledTimes(1);
  });
});
