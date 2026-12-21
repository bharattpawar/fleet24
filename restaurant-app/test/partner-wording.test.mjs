import test from 'node:test';
import assert from 'node:assert/strict';
import { BOARD_COLUMNS } from '../src/utils/kitchenBoard.ts';
import { boardLabel, partnerWording } from '../src/utils/partnerWording.ts';
import { emptyRestaurantForm, toApplicationPayload, validateRestaurantForm } from '../src/utils/restaurantOnboarding.ts';

test('restaurants, and servers that send no type, keep their wording', () => {
  assert.equal(partnerWording(), partnerWording('restaurant'));
  assert.equal(partnerWording(null).ordersTab, 'Kitchen');
  assert.equal(partnerWording().markReady, 'Mark ready');
  for (const column of BOARD_COLUMNS) assert.equal(boardLabel(column.key), column.label);
});

test('a grocery shop packs orders', () => {
  assert.equal(boardLabel('preparing', 'grocery'), 'Packing');
  assert.equal(boardLabel('ready_for_pickup', 'grocery'), 'Packed, ready for pickup');
});

test('no restaurant word is left in the grocery wording', () => {
  for (const [key, text] of Object.entries(partnerWording('grocery'))) {
    assert.doesNotMatch(String(text), /kitchen|restaurant|dish|menu|cook|cuisine/i, key);
  }
});

const complete = (over) => ({
  ...emptyRestaurantForm(), restaurantName: 'Sharma Store', ownerName: 'Rakesh Sharma', contactPhone: '9811100000',
  outletAddress: 'Shop 4, Noida', latitude: 28.5, longitude: 77.3, fssaiNumber: '12345678901234', panNumber: 'ABCDE1234F',
  bankAccountHolder: 'Rakesh Sharma', bankAccountNumber: '123456789012', bankAccountNumberConfirm: '123456789012',
  bankIfsc: 'HDFC0001234', ...over,
});

test('a grocery shop registers without cuisines and says its type', () => {
  const form = complete({ vertical: 'grocery' });
  assert.deepEqual(validateRestaurantForm(form), {});
  const body = toApplicationPayload({ ...form, cuisines: ['Thali'] });
  assert.equal(body.vertical, 'grocery');
  assert.equal('cuisines' in body, false);
  assert.equal(validateRestaurantForm({ ...form, restaurantName: '' }).restaurantName, 'Enter your shop name.');
});

test('a restaurant sends the same body as before, and says its type only when changing back', () => {
  const form = complete({ cuisines: ['Thali'] });
  assert.equal('vertical' in toApplicationPayload(form), false);
  assert.equal('vertical' in toApplicationPayload(form, 'restaurant'), false);
  assert.equal(toApplicationPayload(form, 'grocery').vertical, 'restaurant');
  assert.equal(validateRestaurantForm(complete()).cuisines, 'Pick at least one cuisine.');
});
