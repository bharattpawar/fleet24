const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, nodes, textOf, buttons } = require('./render.js');

const app = harness();
const { KitchenOrderCard } = app.load('src/components/KitchenOrderCard');
const { orderAge, isWaiting } = app.load('src/utils/orderAge');

const NOW = Date.parse('2026-01-01T10:00:00Z');
const minutesAgo = (minutes) => new Date(NOW - minutes * 60000).toISOString();
const newOrder = {
  id: 'o1', orderNumber: 'F24-7', status: 'placed', totalPayable: '420.00', createdAt: minutesAgo(1), updatedAt: minutesAgo(1),
  customerInstructions: 'Ring the bell',
  items: [{ id: 'i1', itemName: 'Veg Thali', quantity: 2, unitPrice: '150.00', notes: 'No onion' }, { id: 'i2', itemName: 'Lassi', quantity: 3, unitPrice: '40.00' }],
};
const all = { onAccept() {}, onReject() {}, onStartPreparing() {}, onMarkReady() {} };
const card = (order, props) => KitchenOrderCard({ order: { ...newOrder, ...order }, mode: 'accordion', selected: false, now: NOW, onPressDetails() {}, ...all, ...props });

test('a new order shows its items, notes, total and both answers while collapsed', () => {
  const tree = card();
  const text = textOf(tree);
  for (const expected of ['2×', 'Veg Thali', '3×', 'Lassi', 'No onion', 'Ring the bell', '₹420.00']) assert.ok(text.includes(expected), expected);
  assert.deepEqual(buttons(tree), ['Decline order F24-7', 'Accept, order F24-7']);
});

test('one tap on Accept answers the order, without opening it first', () => {
  let accepted = 0;
  let opened = 0;
  const tree = card({}, { onAccept: () => { accepted += 1; }, onPressDetails: () => { opened += 1; } });
  nodes(tree).find((node) => node.props.accessibilityLabel === 'Accept, order F24-7').props.onPress();
  assert.deepEqual([accepted, opened], [1, 0]);
});

test('answers are hidden from people who may not give them', () => {
  assert.deepEqual(buttons(card({}, { onAccept: undefined, onReject: undefined })), []);
  assert.deepEqual(buttons(card({ status: 'confirmed' }, { onStartPreparing: undefined })), []);
  assert.deepEqual(buttons(card({ status: 'preparing' }, { onMarkReady: undefined })), []);
});

test('both answers are locked while the server has not replied', () => {
  const locked = nodes(card({}, { actionLoading: true, actionsDisabled: true })).filter((node) => node.props.accessibilityLabel?.includes('order F24-7'));
  assert.equal(locked.length, 2);
  for (const node of locked) assert.equal(node.props.disabled, true);
});

test('a later order is short, with its next step in reach', () => {
  const tree = card({ status: 'confirmed' });
  assert.deepEqual(buttons(tree), ['Start preparing, order F24-7']);
  assert.match(textOf(tree), /2× Veg Thali \| \+1 more/);
  assert.doesNotMatch(textOf(tree), /Lassi/);
});

test('a grocery card never speaks of a kitchen or dishes', () => {
  for (const status of ['placed', 'confirmed', 'preparing', 'ready_for_pickup', 'delivered', 'rejected', 'cancelled']) {
    const tree = card({ status, items: [{ id: 'i1', itemName: 'Milk', quantity: 1 }] }, { vertical: 'grocery', selected: true });
    assert.doesNotMatch(`${textOf(tree)} ${buttons(tree)}`, /kitchen|dish|cook|preparing|restaurant/i, status);
  }
});

test('only a new order can be waiting, from five minutes, and nothing is ever called late', () => {
  assert.equal(isWaiting({ status: 'placed', createdAt: minutesAgo(4) }, NOW), false);
  assert.equal(isWaiting({ status: 'placed', createdAt: minutesAgo(5) }, NOW), true);
  assert.equal(isWaiting({ status: 'preparing', createdAt: minutesAgo(50) }, NOW), false);
  // Time before the payment does not count.
  assert.equal(isWaiting({ status: 'placed', createdAt: minutesAgo(9), placedAt: minutesAgo(1) }, NOW), false);
  assert.match(textOf(card({ createdAt: minutesAgo(8) })), /Waiting/);
  assert.doesNotMatch(textOf(card({ createdAt: minutesAgo(80) })), /late|delay/i);
  assert.equal(orderAge(minutesAgo(0), NOW), 'Just now');
  assert.equal(orderAge(minutesAgo(125), NOW), '2 hr ago');
});
