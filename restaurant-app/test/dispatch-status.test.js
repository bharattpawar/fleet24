const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, textOf } = require('./render.js');

const { KitchenOrderCard } = harness().load('src/components/KitchenOrderCard');

function render(dispatch, props = {}) {
  const order = { id: 'o1', orderNumber: 'F24-7', status: 'preparing', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), items: [], dispatch };
  return textOf(KitchenOrderCard({ order, mode: 'detail', selected: true, now: Date.now(), ...props }));
}

test('the kitchen card shows "searching" while no rider has been assigned', () => {
  const text = render({ state: 'searching', riderName: null, message: 'No rider is available yet, and we keep retrying automatically.' });
  assert.match(text, /Finding a delivery partner/);
  assert.match(text, /keep retrying/);
});

test('it names the assigned rider', () => {
  const text = render({ state: 'assigned', riderName: 'Ravi', message: 'Ravi is assigned and on the way to your restaurant.' });
  assert.match(text, /Delivery partner/);
  assert.match(text, /Ravi is assigned/);
});

test('it shows nothing before dispatch starts or after cancellation', () => {
  for (const state of ['not_started', 'cancelled']) {
    assert.doesNotMatch(render({ state, riderName: null, message: 'x-hidden' }), /x-hidden/);
  }
});

test('a grocery shop packs, and is told a rider comes only once the order is packed', () => {
  const dispatch = { state: 'not_started', riderName: null, message: 'A delivery partner is requested once it is packed.' };
  const text = render(dispatch, { vertical: 'grocery' });
  assert.match(text, /Packing/);
  assert.match(text, /requested once it is packed/);
  assert.doesNotMatch(text, /Preparing|kitchen/i);
});
