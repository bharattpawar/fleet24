const test = require('node:test');
const assert = require('node:assert/strict');
const { load, real, nodes, textOf, reactNative, theme } = require('./load-component.js');
const { gpsState, tripDistance } = require('../src/utils/riderDisplay.ts');

const shared = {
  'react-native': reactNative, '../theme/appStyles': theme.appStyles, '../theme/tokens': theme.tokens, '../theme/motion': theme.motion,
  '../utils/riderDisplay': { gpsState, tripDistance }, './ui/PressableScale': { PressableScale: 'PressableScale' },
};

const { NewOrderCard } = load('components/NewOrderCard.tsx', { ...shared, '../utils/deliveryStage': real('components/x', '../utils/deliveryStage') });
const order = { orderId: 'o1', orderNumber: 'F24-7', status: 'accepted', distanceKm: 2.4, outlet: { name: 'Kulcha Hub' } };
const card = (over) => NewOrderCard({ delivery: { ...order, ...over }, actionLabel: 'OK', onAction: () => {} });

test('a new order says where to go and offers nothing to accept, reject or race against', () => {
  const text = textOf(card());
  assert.match(text, /New order.*Kulcha Hub.*F24-7 · 2\.4 km trip.*It’s yours\. Go to pickup\./);
  assert.doesNotMatch(text, /accept|reject|decline|second|expire/i);
});

test('a missing distance is left out, not guessed', () => {
  for (const distanceKm of [undefined, null, 0]) assert.doesNotMatch(textOf(card({ distanceKm })), /km/);
});

test('an order that is already on its way is not announced as new', () => {
  for (const status of ['at_restaurant', 'picked_up', 'arrived_customer']) assert.equal(card({ status }), null);
});

test('the control stays on the old state, and busy, until the server confirms', () => {
  const { AvailabilityControl } = load('components/AvailabilityControl.tsx', shared);
  const control = nodes(AvailabilityControl({ isOnline: false, isLoading: true, error: null, onToggle: () => {} })).find((n) => n.type === 'PressableScale');
  assert.equal(control.props.disabled, true);
  assert.deepEqual({ ...control.props.accessibilityState }, { checked: false, busy: true, disabled: true });
  assert.match(textOf(control), /Go online/);

  const { RiderStatusCard } = load('components/RiderStatusCard.tsx', { ...shared, '../hooks/useAppActive': { useAppActive: () => true } });
  const status = (over) => nodes(RiderStatusCard({ isOnline: false, isUpdating: false, gpsStatus: 'active', isConnected: true, isPreview: false, ...over }));
  const shown = (tree) => textOf(tree.find((n) => n.props['aria-hidden'] === false));
  assert.match(shown(status({ isUpdating: true })), /You’re offline.*Updating/);
  assert.match(shown(status({ isOnline: true })), /You’re online.*Waiting for the next order.*GPS ready.*Connected/);
  assert.match(shown(status({ isOnline: true, gpsStatus: 'services_disabled' })), /won’t get orders.*Location off/);
});

test('the balance is never shown as zero while it is loading or when it failed', () => {
  const { EarningsCard } = load('components/EarningsCard.tsx', { ...shared, './ui/Skeleton': { Skeleton: 'Skeleton', SkeletonGroup: 'SkeletonGroup' } });
  assert.doesNotMatch(textOf(EarningsCard({ summary: null, failed: false })), /₹/);
  assert.match(textOf(EarningsCard({ summary: null, failed: true })), /Couldn’t load/);
  const loaded = textOf(EarningsCard({ summary: { availableBalance: '550', todayEarned: '0.00', lifetimeCompletedDeliveries: 0 }, failed: false }));
  assert.match(loaded, /Available balance.*₹550\.00/);
  assert.doesNotMatch(loaded, /today|trips/i);
});
