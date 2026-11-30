import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { DelayedOrdersPanel } from './DelayedOrdersPanel';

describe('DelayedOrdersPanel', () => {
  it('lists late orders with how late they are and a link to each order', () => {
    render(<MemoryRouter><DelayedOrdersPanel isLoading={false} isError={false} onRetry={vi.fn()} data={{
      total: 1,
      thresholds: { preparing: 35 },
      items: [{
        orderId: 'o1', orderNumber: 'FL-1', status: 'preparing', reason: 'Kitchen is taking long', minutesInStatus: 50,
        thresholdMinutes: 35, statusSince: '2026-11-30T10:00:00Z', restaurantName: 'Spice Hub', outletName: 'Sector 18',
        outletPhone: '9000000000', totalPayable: '300', placedAt: null,
      }],
    }} /></MemoryRouter>);
    expect(screen.getByText('1 delayed order needs attention')).toBeInTheDocument();
    expect(screen.getByText('15 min')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open order' })).toHaveAttribute('href', '/orders?search=FL-1');
  });

  it('says so when nothing is late', () => {
    render(<MemoryRouter><DelayedOrdersPanel isLoading={false} isError={false} onRetry={vi.fn()} data={{ total: 0, thresholds: {}, items: [] }} /></MemoryRouter>);
    expect(screen.getByText('No delayed orders right now.')).toBeInTheDocument();
  });
});
