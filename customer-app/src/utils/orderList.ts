import { orderWording, type OrderVertical } from './orderWording';

interface ListedOrder {
  status: string;
  createdAt: string;
  paymentStatus?: string;
  vertical?: OrderVertical;
  refund?: { status: string } | null;
}

const RUNNING = ['pending_payment', 'placed', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'];

/** Still on its way, or still waiting to be paid. */
export const isRunning = (status: string) => RUNNING.includes(status);

/** Filled parts of the four-part bar: placed, being made, on the way, delivered. 0 when it has none. */
export function progressParts(status: string): number {
  switch (status) {
    case 'placed': return 1;
    case 'confirmed':
    case 'preparing': return 2;
    case 'ready_for_pickup':
    case 'out_for_delivery': return 3;
    case 'delivered': return 4;
    default: return 0;
  }
}

export type OrderTone = 'good' | 'waiting' | 'bad' | 'neutral';

/** What the customer reads as the order's status. An unknown status never claims anything about money. */
export function orderStatusLabel({ status, paymentStatus, refund, vertical }: ListedOrder, verifying = false): { label: string; tone: OrderTone } {
  const words = orderWording(vertical);
  switch (status) {
    case 'placed': return { label: 'Confirmed', tone: 'good' };
    case 'confirmed': return { label: words.accepted, tone: 'good' };
    case 'preparing': return { label: words.preparingBadge, tone: 'good' };
    case 'ready_for_pickup': return { label: 'Ready for pickup', tone: 'good' };
    case 'out_for_delivery': return { label: 'Out for delivery', tone: 'good' };
    case 'delivered': return { label: 'Delivered', tone: 'good' };
    case 'pending_payment':
      return { label: paymentStatus === 'failed' ? 'Payment failed' : verifying ? 'Verifying payment' : 'Awaiting payment', tone: 'waiting' };
    case 'payment_conflict':
      return {
        label: refund?.status === 'processed' ? 'Refund completed' : refund?.status === 'pending' ? 'Refund in progress' : refund?.status === 'failed' ? 'Refund needs review' : 'Payment under review',
        tone: 'waiting',
      };
    case 'cancelled':
      return { label: refund?.status === 'processed' ? 'Cancelled and refunded' : refund?.status === 'pending' ? 'Cancelled · refund in progress' : 'Cancelled', tone: 'bad' };
    case 'rejected': return { label: 'Rejected', tone: 'bad' };
    default: {
      const text = status.replace(/_/g, ' ');
      return { label: text ? text[0].toUpperCase() + text.slice(1) : 'Order recorded', tone: 'neutral' };
    }
  }
}

export type OrderRow<T> = { kind: 'heading'; id: string; title: string } | { kind: 'order'; id: string; order: T };

const monthTitle = (date: Date, now: Date) =>
  date.getMonth() === now.getMonth() && date.getFullYear() === now.getFullYear()
    ? 'This month'
    : date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });

/** Running orders first, then the past ones under their months. Keeps the order the list came in. */
export function orderRows<T extends ListedOrder & { id: string }>(orders: T[], now = new Date()): OrderRow<T>[] {
  const row = (order: T): OrderRow<T> => ({ kind: 'order', id: order.id, order });
  const running = orders.filter((order) => isRunning(order.status));
  const rows: OrderRow<T>[] = running.length ? [{ kind: 'heading', id: 'running', title: 'In progress' }, ...running.map(row)] : [];
  let title = '';
  for (const order of orders.filter(({ status }) => !isRunning(status))) {
    const next = monthTitle(new Date(order.createdAt), now);
    if (next !== title) rows.push({ kind: 'heading', id: `month-${next}`, title: (title = next) });
    rows.push(row(order));
  }
  return rows;
}
