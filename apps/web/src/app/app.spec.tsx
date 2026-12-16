// nexxo-fp: 62984933
import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { App } from './app';

vi.mock('axios', () => ({
  default: { get: vi.fn().mockResolvedValue({ data: { status: 'ok', service: 'api' } }) },
}));

describe('App', () => {
  it('renders the API connectivity example', async () => {
    render(<App />);
    expect(screen.getByText('API connectivity')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Check connection' })).toBeTruthy();
    expect(await screen.findByText(/API returned ok from api/)).toBeTruthy();
  });
});
