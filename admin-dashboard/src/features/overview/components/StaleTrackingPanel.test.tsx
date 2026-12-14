import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { StaleTrackingPanel } from './StaleTrackingPanel';

const item = {
  deliveryId: 'd1', orderId: 'o1', orderNumber: 'F24-9', deliveryStatus: 'picked_up', pickedUpAt: null,
  lastLocationAt: '2026-12-15T10:00:00Z', minutesSilent: 14, riderName: 'Ravi', riderPhone: '+919000000000',
};

describe('StaleTrackingPanel', () => {
  it('shows the order, delivery status, last location time and how to reach the rider', () => {
    render(<MemoryRouter><StaleTrackingPanel data={{ thresholdMinutes: 10, items: [item] }} /></MemoryRouter>);
    expect(screen.getByText('#F24-9')).toBeTruthy();
    expect(screen.getByText('Picked up, on the way')).toBeTruthy();
    expect(screen.getByText(/14 min ago/)).toBeTruthy();
    expect(screen.getByText('+919000000000')).toBeTruthy();
    expect(screen.getByText(/not reassigned or completed automatically/)).toBeTruthy();
  });

  it('says so when no location was ever received', () => {
    render(<MemoryRouter><StaleTrackingPanel data={{ thresholdMinutes: 10, items: [{ ...item, lastLocationAt: null }] }} /></MemoryRouter>);
    expect(screen.getByText(/never received/)).toBeTruthy();
  });

  it('stays out of the way when nothing is silent', () => {
    const { container } = render(<MemoryRouter><StaleTrackingPanel data={{ thresholdMinutes: 10, items: [] }} /></MemoryRouter>);
    expect(container.textContent).toBe('');
  });
});
