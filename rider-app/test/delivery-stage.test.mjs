import test from 'node:test';
import assert from 'node:assert/strict';
import { nextDeliveryStep, pickupWording } from '../src/utils/deliveryStage.ts';

test('walks the rider through each stage in order', () => {
  assert.deepEqual(nextDeliveryStep('accepted'), { action: 'arrive_restaurant', label: 'CONFIRM ARRIVAL AT RESTAURANT' });
  assert.equal(nextDeliveryStep('assigned')?.action, 'arrive_restaurant');
  assert.equal(nextDeliveryStep('at_restaurant')?.action, 'pickup');
  assert.equal(nextDeliveryStep('picked_up')?.action, 'arrive_customer');
});

test('at the customer the rider marks it delivered, with no OTP step', () => {
  const step = nextDeliveryStep('arrived_customer');
  assert.deepEqual(step, { action: 'mark_delivered', label: 'MARK DELIVERED' });
  assert.doesNotMatch(step.label, /OTP/i);
});

test('finished or unknown deliveries have no next step', () => {
  assert.equal(nextDeliveryStep('completed'), null);
  assert.equal(nextDeliveryStep('cancelled'), null);
  assert.equal(nextDeliveryStep('ARRIVED_CUSTOMER')?.action, 'mark_delivered');
});

test('grocery orders say shop and keep the same steps', () => {
  assert.deepEqual(nextDeliveryStep('accepted', 'grocery'), { action: 'arrive_restaurant', label: 'CONFIRM ARRIVAL AT SHOP' });
  assert.deepEqual(nextDeliveryStep('at_restaurant', 'grocery'), { action: 'pickup', label: 'CONFIRM ORDER PICKED UP' });
  assert.equal(nextDeliveryStep('picked_up', 'grocery')?.label, nextDeliveryStep('picked_up')?.label);
  assert.doesNotMatch(JSON.stringify(pickupWording('grocery')).toLowerCase(), /restaurant|kitchen|food/);
});

test('restaurant orders, and servers that send no type, read exactly as before', () => {
  assert.equal(nextDeliveryStep('at_restaurant')?.label, 'CONFIRM FOOD PICKED UP');
  assert.equal(pickupWording().eyebrow, 'PICK UP FROM KITCHEN');
  assert.equal(pickupWording('restaurant'), pickupWording());
});
