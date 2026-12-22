import { isGrocery } from '../common/vertical';
import type { Vertical } from '../database/schema/enums';

/**
 * Plain-language dispatch status shown to the restaurant (and reusable elsewhere).
 * Derived only from the committed order and delivery rows, so it never claims more than the
 * backend has actually recorded. Assignment is direct and automatic (nearest eligible rider, no
 * offer to accept); when nobody is available the delivery stays `unassigned` and the dispatch
 * worker keeps retrying.
 */
export type DispatchState =
  | 'not_started'
  | 'searching'
  | 'assigned'
  | 'picked_up'
  | 'delivered'
  | 'cancelled';

export interface DispatchStatus {
  state: DispatchState;
  /** Rider name once a rider holds the delivery. */
  riderName: string | null;
  message: string;
}

export interface DispatchDeliveryRow {
  status: string;
  rider?: { fullName?: string | null } | null;
}

const PRE_DISPATCH_ORDER_STATUSES = new Set(['pending_payment', 'placed', 'payment_conflict']);
const CLOSED_ORDER_STATUSES = new Set(['cancelled', 'rejected']);

/** A grocery order gets no rider before it is packed (RiderAssignmentService.dispatchableStatuses). */
const GROCERY_PACKING_STATUSES = new Set(['confirmed', 'preparing']);

export function deriveDispatchStatus(
  orderStatus: string,
  delivery: DispatchDeliveryRow | null | undefined,
  vertical?: Vertical,
): DispatchStatus {
  const riderName = delivery?.rider?.fullName?.trim() || null;
  const grocery = isGrocery({ vertical });
  const place = grocery ? 'shop' : 'restaurant';
  const who = riderName ?? 'A rider';

  if (CLOSED_ORDER_STATUSES.has(orderStatus) || delivery?.status === 'cancelled' || delivery?.status === 'failed') {
    return { state: 'cancelled', riderName: null, message: 'No delivery is needed for this order.' };
  }
  if (orderStatus === 'delivered' || delivery?.status === 'completed') {
    return { state: 'delivered', riderName, message: 'Delivered to the customer.' };
  }
  if (PRE_DISPATCH_ORDER_STATUSES.has(orderStatus) || (grocery && GROCERY_PACKING_STATUSES.has(orderStatus))) {
    return {
      state: 'not_started',
      riderName: null,
      message: grocery
        ? 'A delivery partner is requested once you mark the order as packed.'
        : 'A delivery partner is requested once you accept the order.',
    };
  }

  switch (delivery?.status) {
    case 'assigned': // legacy timed offer, re-dispatched directly by the worker
    case 'accepted':
      return { state: 'assigned', riderName, message: `${who} is assigned and on the way to your ${place}.` };
    case 'at_restaurant':
      return { state: 'assigned', riderName, message: `${who} is at your ${place}.` };
    case 'picked_up':
    case 'arrived_customer':
      return { state: 'picked_up', riderName, message: `${who} has the order and is delivering it.` };
    default:
      // No delivery row yet, or `unassigned`: no eligible rider has taken it. Retries are automatic.
      return {
        state: 'searching',
        riderName: null,
        message: 'Finding a delivery partner. No rider is available yet, and we keep retrying automatically.',
      };
  }
}
