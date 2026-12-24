import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NotificationsScreen } from './NotificationsScreen';
import { notificationsApi } from '@/lib/api/notifications';

vi.mock('@/lib/api/notifications', () => ({
  notificationsApi: { history: vi.fn(), outlets: vi.fn(), audience: vi.fn(), send: vi.fn() },
}));

const sent = {
  id: 'n1', audience: 'customers' as const, kind: 'offer' as const, toOnePerson: false, targetName: null, title: 'Free delivery', body: 'Tonight only',
  link: 'outlet' as const, outletName: 'Main Branch', devices: 12, sent: 11, failed: 1, createdAt: '2026-12-24T10:00:00Z', sentBy: 'Bharat', status: 'sent' as const,
};
const show = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><NotificationsScreen /></QueryClientProvider>);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('NotificationsScreen', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(notificationsApi.history).mockResolvedValue({ items: [sent], pagination: { page: 1, total: 1, totalPages: 1 } });
    vi.mocked(notificationsApi.audience).mockResolvedValue({ people: 120, devices: 131, personName: null });
    vi.mocked(notificationsApi.send).mockResolvedValue({ id: 'n2', devices: 131 });
  });

  it('lists what was sent, to whom and how many phones took it', async () => {
    show();
    expect(await screen.findByText('Free delivery')).toBeTruthy();
    expect(screen.getByText('All customers')).toBeTruthy();
    expect(screen.getByText('Main Branch')).toBeTruthy();
    expect(screen.getByText('11 / 12')).toBeTruthy();
  });

  it('shows the count and sends only after the confirmation', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New notification' }));
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByRole('alert').textContent).toContain('Write a title.');
    expect(notificationsApi.audience).not.toHaveBeenCalled();
    type(/^Title/, ' Hello ');
    type(/^Message/, 'Good evening');
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText('Send to 120 people?')).toBeTruthy();
    expect(notificationsApi.send).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Send now' }));
    await waitFor(() => expect(notificationsApi.send).toHaveBeenCalledTimes(1));
    expect(vi.mocked(notificationsApi.send).mock.calls[0][0]).toMatchObject({ audience: 'customers', kind: 'offer', title: 'Hello', body: 'Good evening', link: 'home' });
    expect(await screen.findByText(/Sending to 131 phones/)).toBeTruthy();
  });

  it('keeps the text when going back, and sends riders a plain update', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'New notification' }));
    type('Opens', 'orders');
    type('Send to', 'riders');
    type('Who', 'one');
    type(/^Title/, 'Rain today');
    type(/^Message/, 'Ride safely');
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(screen.getByRole('alert').textContent).toContain('10-digit');
    type('Phone number', '98765 43210');
    vi.mocked(notificationsApi.audience).mockResolvedValue({ people: 0, devices: 0, personName: 'Ravi' });
    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    expect(await screen.findByText('Nobody can get this message')).toBeTruthy();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Send now' }).disabled).toBe(true);
    expect(notificationsApi.audience).toHaveBeenCalledWith({ audience: 'riders', kind: 'update', phone: '98765 43210' });
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(await screen.findByDisplayValue('Rain today')).toBeTruthy();
  });
});
