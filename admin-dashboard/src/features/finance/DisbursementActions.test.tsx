import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { disbursementsApi } from '@/lib/api/disbursements';
import { DisbursementsScreen } from './DisbursementsScreen';

vi.mock('@/lib/api/disbursements', () => ({
  disbursementsApi: {
    settlements: vi.fn(), payouts: vi.fn(), balance: vi.fn(), earnings: vi.fn(),
    approvePayout: vi.fn(), rejectPayout: vi.fn(), processPayout: vi.fn(),
    generateSettlement: vi.fn(), approveSettlement: vi.fn(), processSettlement: vi.fn(),
  },
  apiErrorMessage: (e: { message?: string }) => e?.message ?? 'error',
}));
vi.mock('@/lib/api/restaurants', () => ({ restaurantsApi: { listRestaurants: vi.fn().mockResolvedValue({ data: [] }) } }));

const id = '12345678-1234-4234-8234-123456789012';
const date = '2026-11-13T00:00:00Z';
const payout = (status: string) => ({
  id, currency: 'INR', createdAt: date, updatedAt: date, approvedAt: null, failureReason: null,
  riderId: id, riderName: 'Ravi', amount: '500', requestedAt: date, rejectedAt: null, rejectionReason: null,
  processedAt: null, providerTransferId: null, status,
});

function openPayouts() {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  render(<QueryClientProvider client={new QueryClient()}>
    <MemoryRouter><DisbursementsScreen mode="payouts" /></MemoryRouter>
  </QueryClientProvider>);
}

describe('Payout actions', () => {
  it('approves a requested payout', async () => {
    vi.mocked(disbursementsApi.payouts).mockResolvedValue({ pagination: { page: 1, total: 1, totalPages: 1 }, items: [payout('requested')] });
    vi.mocked(disbursementsApi.balance).mockResolvedValue({ currency: 'INR', availableBalance: '500', totalEarned: '500', totalWithdrawn: '0', reservedPending: '500' });
    vi.mocked(disbursementsApi.earnings).mockResolvedValue({ pagination: { page: 1, total: 0, totalPages: 1 }, items: [] });
    vi.mocked(disbursementsApi.approvePayout).mockResolvedValue(payout('approved') as never);
    openPayouts();
    fireEvent.click(await screen.findByRole('button', { name: 'View details' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Approve' }));
    expect(disbursementsApi.approvePayout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Approve now' }));
    await waitFor(() => expect(disbursementsApi.approvePayout).toHaveBeenCalledWith(id));
    expect(await screen.findByRole('button', { name: 'Record bank payment' })).toBeInTheDocument();
  });

  it('records a manual bank payment with its UTR and shows server errors', async () => {
    vi.mocked(disbursementsApi.payouts).mockResolvedValue({ pagination: { page: 1, total: 1, totalPages: 1 }, items: [payout('approved')] });
    vi.mocked(disbursementsApi.processPayout).mockRejectedValueOnce(new Error('Payout must be approved first'));
    vi.mocked(disbursementsApi.processPayout).mockResolvedValueOnce({ ...payout('processed'), providerTransferId: 'manual:UTR123' } as never);
    openPayouts();
    fireEvent.click(await screen.findByRole('button', { name: 'View details' }));
    fireEvent.change(await screen.findByLabelText(/bank reference/i), { target: { value: ' UTR123 ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Record bank payment' }));
    expect(disbursementsApi.processPayout).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Yes, it is paid' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Payout must be approved first');
    fireEvent.click(screen.getByRole('button', { name: 'Yes, it is paid' }));
    await waitFor(() => expect(disbursementsApi.processPayout).toHaveBeenLastCalledWith(id, 'UTR123'));
  });
});
