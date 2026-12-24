import { orderRows, orderStatusLabel, progressParts } from './orderList';

const order = (id: string, status: string, createdAt: string) => ({ id, status, createdAt });

it('puts running orders first and the rest under their months', () => {
  const rows = orderRows([
    order('a', 'delivered', '2026-12-20T10:00:00Z'),
    order('b', 'preparing', '2026-12-19T10:00:00Z'),
    order('c', 'cancelled', '2026-12-02T10:00:00Z'),
    order('d', 'delivered', '2026-11-15T10:00:00Z'),
  ], new Date('2026-12-24T10:00:00Z'));
  expect(rows.map((row) => (row.kind === 'heading' ? row.title : row.id))).toEqual(['In progress', 'b', 'This month', 'a', 'c', 'November 2026', 'd']);
  expect(orderRows([])).toEqual([]);
});

it('names a status without claiming anything the server did not say', () => {
  const base = { createdAt: '' };
  expect(orderStatusLabel({ ...base, status: 'delivered' })).toEqual({ label: 'Delivered', tone: 'good' });
  expect(orderStatusLabel({ ...base, status: 'cancelled', refund: { status: 'pending' } }).label).toBe('Cancelled · refund in progress');
  expect(orderStatusLabel({ ...base, status: 'payment_conflict' }).label).toBe('Payment under review');
  expect(orderStatusLabel({ ...base, status: 'some_new_state' })).toEqual({ label: 'Some new state', tone: 'neutral' });
  expect(orderStatusLabel({ ...base, status: '' }).label).toBe('Order recorded');
});

it('fills the bar only for orders that move', () => {
  expect(['placed', 'preparing', 'out_for_delivery', 'delivered', 'pending_payment', 'cancelled'].map(progressParts)).toEqual([1, 2, 3, 4, 0, 0]);
});
