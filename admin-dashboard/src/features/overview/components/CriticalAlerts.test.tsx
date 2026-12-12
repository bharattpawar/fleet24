import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { CriticalAlerts } from './CriticalAlerts';
import type { OverviewMetricsResponse } from '@/types/dashboard';

const metrics = {
  deliveries: { unassignedDeliveries: 2, expiredOffers: 0 }, orders: { awaitingRiderAssignment: 2 },
  riders: { pendingVerification: 3, suspendedRiders: 0 }, financials: { pendingRefundAmount: 250 },
} as OverviewMetricsResponse;

describe('operational alert actions', () => {
  it('links outstanding work to its working management screen', () => {
    render(<MemoryRouter><CriticalAlerts overview={metrics} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: /Open dispatch/ })).toHaveAttribute('href', '/dispatch');
    expect(screen.getByRole('link', { name: /Review refunds/ })).toHaveAttribute('href', '/finance/refunds');
    expect(screen.getByRole('link', { name: /Review riders/ })).toHaveAttribute('href', '/riders');
    expect(screen.queryByText(/Orders Awaiting Rider/)).not.toBeInTheDocument();
  });

  it('does not invent alerts while overview data is unavailable', () => {
    render(<MemoryRouter><CriticalAlerts /></MemoryRouter>);
    expect(screen.queryByRole('region')).not.toBeInTheDocument();
  });
});
