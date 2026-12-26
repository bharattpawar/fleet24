const test = require('node:test');
const assert = require('node:assert/strict');
const { load, recordingReact, nodes, textOf, reactNative, theme } = require('./load-component.js');
const riderDisplay = require('../src/utils/riderDisplay.ts');
const riderOnboarding = require('../src/utils/riderOnboarding.ts');

const { groupByDay, payoutProblem } = riderDisplay;
const shared = {
  'react-native': reactNative, '../theme/appStyles': theme.appStyles, '../theme/tokens': theme.tokens,
  '../utils/riderDisplay': riderDisplay, '../utils/riderOnboarding': riderOnboarding,
  './ui/BottomSheet': { BottomSheet: 'BottomSheet' }, './ui/Button': { Button: 'BigButton' }, './ui/Field': { Field: 'Field' },
};
const settled = () => new Promise((resolve) => setImmediate(resolve));

test('history is grouped by day, and a missing date is not turned into one', () => {
  const now = new Date(2026, 11, 23, 9, 0);
  const at = (...parts) => ({ createdAt: new Date(...parts).toISOString() });
  const days = groupByDay([at(2026, 11, 23, 8, 0), at(2026, 11, 23, 0, 5), at(2026, 11, 22, 23, 55), at(2026, 10, 3), at(2025, 10, 3), { createdAt: '' }], now);
  assert.deepEqual(days.map((day) => day.items.length), [2, 1, 1, 1, 1]);
  assert.deepEqual(days.slice(0, 2).map((day) => day.label), ['Today', 'Yesterday']);
  assert.match(days[2].label, /3 November$/);
  assert.match(days[3].label, /2025/);
  assert.equal(days[4].label, null);
});

test('the withdraw checks and their words did not change', () => {
  for (const amount of ['', 'abc', '0', '-5']) assert.equal(payoutProblem(amount, 500), 'Please enter a valid payout amount.');
  assert.equal(payoutProblem('500.01', 500), 'You can withdraw up to ₹500.00.');
  assert.equal(payoutProblem('500.00', 500), null);
});

/** The sheet with `amount` typed in; `state` collects what it stores. */
function withdraw(amount, onSubmit) {
  const state = [];
  const react = recordingReact(state);
  let first = true;
  const useState = (initial) => {
    if (!first) return react.useState(initial);
    first = false;
    return [amount, (value) => state.push(value)];
  };
  const calls = { closed: 0 };
  const { WithdrawSheet } = load('components/WithdrawSheet.tsx', { ...shared, react: { ...react, useState } });
  const sheet = WithdrawSheet({ visible: true, available: 300, onClose: () => { calls.closed += 1; }, onSubmit });
  return { sheet, state, calls, confirm: () => sheet.props.footer.props.onPress() };
}

test('withdraw offers only amounts the rider has', () => {
  const { sheet } = withdraw('', async () => {});
  assert.match(textOf(sheet), /₹100 \| ₹250 \| All/);
  assert.equal(nodes(sheet).some((n) => n.props.accessibilityLabel === 'All, ₹300.00'), true);
});

test('a withdrawal that is refused stays open and says why', async () => {
  const sent = [];
  const tooMuch = withdraw('301', async (amount) => sent.push(amount));
  await tooMuch.confirm();
  assert.deepEqual(sent, []);
  assert.ok(tooMuch.state.includes('You can withdraw up to ₹300.00.'));

  const refused = withdraw('100', async () => { throw new Error('Try tomorrow'); });
  await refused.confirm();
  assert.ok(refused.state.includes('Try tomorrow'));
  assert.equal(refused.calls.closed, 0);
  assert.equal(refused.state.at(-1), false, 'the button is ready again');
});

function account({ profile = {}, activeDelivery = null }) {
  const calls = { loggedOut: 0, asked: [], toasts: [], supportOpened: 0 };
  const { RiderAccountScreen } = load('screens/RiderAccountScreen.tsx', {
    ...shared,
    'react-native-safe-area-context': { SafeAreaView: 'SafeAreaView' },
    '../components/EditProfileSheet': { EditProfileSheet: 'EditProfileSheet' },
    '../components/ui/ConfirmSheet': { confirm: (ask) => calls.asked.push(ask) },
    '../components/ui/Toast': { showToast: (toast) => calls.toasts.push(toast) },
    '../context/RiderAuthContext': { useRiderAuth: () => ({ profile, activeDelivery, logout: () => { calls.loggedOut += 1; } }) },
    '../utils/support': { SUPPORT_EMAIL: 'support@fleet24.in', emailSupport: async () => { calls.supportOpened += 1; } },
  });
  const tree = RiderAccountScreen({});
  return { tree, calls, logout: nodes(tree).find((n) => n.props.accessibilityRole === 'button' && /Log out/.test(textOf(n))) };
}

test('an empty profile shows "Not added" everywhere and offers to add what can be added', () => {
  const { tree } = account({});
  const text = textOf(tree);
  for (const label of ['Name', 'Phone', 'Email', 'Vehicle type', 'Vehicle number', 'Driving licence']) assert.match(text, new RegExp(`${label} \\| Not added`));
  assert.equal(nodes(tree).filter((n) => n.type === 'Button' && / \| Add$/.test(textOf(n))).length, 3);
});

test('the support email is shown and opens an email', () => {
  const { tree, calls } = account({});
  const row = nodes(tree).find((n) => n.props.accessibilityRole === 'button' && /support@fleet24\.in/.test(textOf(n)));
  row.props.onPress();
  assert.equal(calls.supportOpened, 1);
});

test('logging out asks first, and is blocked during a delivery', () => {
  const free = account({});
  free.logout.props.onPress();
  assert.equal(free.calls.loggedOut, 0);
  free.calls.asked[0].onConfirm();
  assert.equal(free.calls.loggedOut, 1);

  const busy = account({ activeDelivery: { orderId: 'o1' } });
  busy.logout.props.onPress();
  assert.equal(busy.calls.asked.length, 0);
  assert.match(busy.calls.toasts[0].title, /active delivery/);
});

test('editing sends only what the server accepts', async () => {
  // UpdateRiderProfileDto in backend/src/riders/dto/rider-profile.dto.ts; anything else is refused.
  const accepted = ['fullName', 'vehicleType', 'vehicleNumber'];
  const sent = [];
  const { EditProfileSheet } = load('components/EditProfileSheet.tsx', {
    ...shared,
    '../api/riderApi': { riderApi: { updateProfile: async (changes) => sent.push(changes) } },
    '../context/RiderAuthContext': { useRiderAuth: () => ({ profile: { fullName: 'Asha', vehicleType: 'scooter', vehicleNumber: null, licenseNumber: null }, isMockSession: false, refreshProfile: async () => null }) },
    './ui/Toast': { showToast: () => {} }, './VehiclePicker': { VehiclePicker: 'VehiclePicker' },
  });
  const sheet = EditProfileSheet({ visible: true, onClose: () => {} });
  [sheet.props.footer.children].flat(Infinity).find((n) => n?.type === 'BigButton').props.onPress();
  await settled();
  assert.equal(sent.length, 1);
  for (const key of Object.keys(sent[0])) assert.ok(accepted.includes(key), key);
});
