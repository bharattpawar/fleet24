import { deriveDispatchStatus } from './dispatch-status';

describe('deriveDispatchStatus', () => {
  it.each(['pending_payment', 'placed', 'payment_conflict'])(
    'says dispatch has not started while the order is %s',
    (status) => {
      expect(deriveDispatchStatus(status, null).state).toBe('not_started');
    },
  );

  it.each([null, undefined, { status: 'unassigned' }])(
    'reports "searching" with automatic retry when an accepted order has no rider (%j)',
    (delivery) => {
      const result = deriveDispatchStatus('confirmed', delivery as any);
      expect(result.state).toBe('searching');
      expect(result.riderName).toBeNull();
      expect(result.message).toMatch(/keep retrying automatically/);
    },
  );

  it('shows a directly assigned rider by name (there is no pending-offer state any more)', () => {
    const result = deriveDispatchStatus('preparing', { status: 'accepted', rider: { fullName: 'Ravi' } });
    expect(result.state).toBe('assigned');
    expect(result.message).toMatch(/Ravi is assigned/);
    // A leftover legacy offer row reads the same until the worker re-dispatches it.
    expect(deriveDispatchStatus('preparing', { status: 'assigned', rider: { fullName: 'Ravi' } }).state).toBe('assigned');
  });

  it.each([
    ['accepted', 'assigned'],
    ['at_restaurant', 'assigned'],
    ['picked_up', 'picked_up'],
    ['arrived_customer', 'picked_up'],
  ])('maps delivery status %s to %s and names the rider', (deliveryStatus, state) => {
    const result = deriveDispatchStatus('ready_for_pickup', { status: deliveryStatus, rider: { fullName: 'Ravi' } });
    expect(result.state).toBe(state);
    expect(result.riderName).toBe('Ravi');
  });

  it('falls back to a neutral name when the rider has none', () => {
    expect(deriveDispatchStatus('confirmed', { status: 'accepted', rider: { fullName: null } }).message).toMatch(/^A rider/);
  });

  it.each([
    ['cancelled', null],
    ['rejected', null],
    ['confirmed', { status: 'cancelled' }],
    ['confirmed', { status: 'failed' }],
  ])('is cancelled for order %s / delivery %j', (orderStatus, delivery) => {
    expect(deriveDispatchStatus(orderStatus, delivery as any).state).toBe('cancelled');
  });

  it('is delivered once the order or delivery is complete', () => {
    expect(deriveDispatchStatus('delivered', { status: 'completed', rider: { fullName: 'Ravi' } }).state).toBe('delivered');
    expect(deriveDispatchStatus('out_for_delivery', { status: 'completed' }).state).toBe('delivered');
  });

  it('says a grocery order waits to be packed, whatever the delivery row holds', () => {
    for (const status of ['placed', 'confirmed', 'preparing']) {
      expect(deriveDispatchStatus(status, { status: 'unassigned' }, 'grocery')).toMatchObject({
        state: 'not_started',
        message: 'A delivery partner is requested once you mark the order as packed.',
      });
    }
    expect(deriveDispatchStatus('ready_for_pickup', { status: 'unassigned' }, 'grocery').state).toBe('searching');
    const assigned = deriveDispatchStatus('ready_for_pickup', { status: 'accepted', rider: { fullName: 'Ravi' } }, 'grocery');
    expect(assigned.message).toBe('Ravi is assigned and on the way to your shop.');
  });
});
