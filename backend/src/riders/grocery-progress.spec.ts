import { groceryStage, pickupPoint } from './grocery-progress';

describe('groceryStage', () => {
  it.each([
    ['pending_payment', undefined, null],
    ['placed', undefined, null],
    ['confirmed', 'unassigned', 'finding_rider'],
    ['confirmed', 'accepted', 'rider_assigned'],
    ['preparing', 'at_restaurant', 'shopping'],
    // The first rider gave the order up after starting.
    ['preparing', 'unassigned', 'finding_rider'],
    ['preparing', 'accepted', 'rider_assigned'],
    ['out_for_delivery', 'picked_up', 'on_the_way'],
    ['out_for_delivery', 'arrived_customer', 'arrived'],
    ['delivered', 'completed', 'delivered'],
    ['cancelled', 'cancelled', null],
  ])('order %s with delivery %s is %s', (order, delivery, stage) => {
    expect(groceryStage(order, delivery)).toBe(stage);
  });
});

describe('pickupPoint', () => {
  const outlet = { latitude: '28.1', longitude: '77.1' };
  const deliveryAddressSnapshot = { feeReference: { latitude: 28.5, longitude: 77.5 } };

  it('is the shop the fee was measured from for grocery, and the outlet otherwise', () => {
    expect(pickupPoint({ vertical: 'grocery', deliveryAddressSnapshot }, outlet)).toEqual({
      latitude: 28.5,
      longitude: 77.5,
    });
    const atOutlet = { latitude: 28.1, longitude: 77.1 };
    expect(pickupPoint({ vertical: 'restaurant', deliveryAddressSnapshot }, outlet)).toEqual(atOutlet);
    expect(pickupPoint({ vertical: 'grocery', deliveryAddressSnapshot: {} }, outlet)).toEqual(atOutlet);
  });
});
