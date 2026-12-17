// nexxo-fp: 62984933
import { fireEvent, render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { App } from './app';

vi.mock('axios', () => ({
  default: {
    get: vi.fn().mockResolvedValue({
      data: {
        status: 'ok',
        info: { database: { status: 'up' }, redis: { status: 'up' } },
      },
    }),
    post: vi.fn().mockResolvedValue({ data: { accessToken: 'test-token' } }),
  },
}));

describe('App', () => {
  it('renders the API connectivity example', async () => {
    render(<App />);
    expect(screen.getByText('API connectivity')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeTruthy();
    expect(await screen.findByText(/API returned ok/)).toBeTruthy();
    expect(await screen.findByText('database: up')).toBeTruthy();
    expect(await screen.findByText('redis: up')).toBeTruthy();
  });

  it('keeps demo authentication disabled unless the local flag is enabled', async () => {
    render(<App authDemoEnabled={false} />);
    expect(screen.getByText(/Demo authentication is disabled/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Create demo JWT' })).toBeNull();
    expect(await screen.findByText(/API returned ok/)).toBeTruthy();
  });

  it('creates a demo JWT and displays identity returned from the protected request context', async () => {
    const axios = await import('axios');
    vi.mocked(axios.default.post).mockResolvedValueOnce({
      data: { accessToken: 'test-token' },
    } as never);
    vi.mocked(axios.default.get).mockImplementation(async (url) => {
      if (url.endsWith('/auth/context')) {
        return {
          data: { sub: 'demo-user-1', email: 'demo@nexxo.local', role: 'tester' },
        } as never;
      }
      return {
        data: { status: 'ok', info: { database: { status: 'up' }, redis: { status: 'up' } } },
      } as never;
    });

    render(<App authDemoEnabled />);
    const createTokenButton = screen.getByRole('button', { name: 'Create demo JWT' });
    fireEvent.click(createTokenButton);
    expect(await screen.findByText('Demo JWT created and held in memory.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Read protected context' }));
    expect(await screen.findByText(/demo@nexxo.local \(tester, sub demo-user-1\)/)).toBeTruthy();
    expect(axios.default.get).toHaveBeenLastCalledWith(expect.stringMatching(/\/auth\/context$/), {
      headers: { Authorization: 'Bearer test-token' },
    });
  });
});
