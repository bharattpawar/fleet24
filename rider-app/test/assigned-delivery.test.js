const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const component = require('./load-component.js');

// Mocked UI test: the component runs with a minimal fake React. It is not a device or native render.
function transpile(file, dependencies = {}) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(join(__dirname, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports, require: (name) => { if (!dependencies[name]) throw Error(name); return dependencies[name]; } },
  );
  return exports;
}

/** What the screen receives: the server's reply, read through the app's real API code. */
async function fetchActive(reply) {
  const { riderApi } = transpile('../src/api/riderApi.ts', {
    './client': { apiRequest: async () => reply },
    '../utils/activeDelivery': transpile('../src/utils/activeDelivery.ts'),
  });
  return riderApi.getActiveOrders();
}

function load(status, vertical, fetched, options = {}) {
  const calls = { released: 0, refreshed: 0, alerts: [], delivered: [], order: [], errors: [], shaken: 0 };
  const step = (name) => async () => {
    calls.order.push(name);
    if (options.fails) throw new Error('No network');
  };
  const { ActiveDeliveryView } = component.load('components/ActiveDeliveryView.tsx', {
    react: options.react,
    'react-native': {
      ...component.reactNative, Linking: { openURL: async () => {} }, useWindowDimensions: () => ({ width: 360, height: 800 }),
    },
    '../theme/tokens': component.theme.tokens,
    '../theme/appStyles': component.theme.appStyles,
    '../api/riderApi': {
      riderApi: { confirmArrival: step('arrived'), confirmPickup: step('pickup'), confirmArrivedCustomer: step('arrived-customer'), completeDelivery: step('complete') },
    },
    './RiderMap': { RiderMap: 'RiderMap' },
    './DeliveryProgress': { DeliveryProgress: 'DeliveryProgress' },
    './ui/Button': { Button: 'BigButton' },
    // The shape of the system dialog, so the checks below read the same as before the sheet.
    './ui/ConfirmSheet': {
      confirm: (ask) => calls.alerts.push([ask.title, ask.message, [{ text: ask.cancelLabel ?? 'Cancel' }, { text: ask.confirmLabel, onPress: ask.onConfirm }]]),
    },
    './ui/Toast': { showToast: () => {} },
    '../hooks/useShake': { useShake: () => ({ shake: () => { calls.shaken += 1; }, shakeStyle: {} }) },
    '../hooks/useStepSwap': { useStepSwap: (shown) => ({ shown, swapStyle: {} }) },
    '../utils/deliveryStage': require('../src/utils/deliveryStage.ts'),
    '../utils/riderDisplay': require('../src/utils/riderDisplay.ts'),
    '../context/RiderAuthContext': {
      useRiderAuth: () => ({
        refreshProfile: async () => null,
        isSocketConnected: options.isConnected ?? true,
        releaseActiveDelivery: async () => { calls.released += 1; return true; },
      }),
    },
    '../utils/address': { addressDetail: () => '', addressTitle: () => 'Flat 1', directionsUrl: () => null, toCoordinate: (latitude, longitude) => (latitude ? { latitude, longitude } : null) },
  });
  const delivery = fetched ?? {
    orderId: 'o1', orderNumber: 'F24-7', status, vertical, restaurant: { name: 'Kulcha Hub', address: 'Alpha', phone: '1', latitude: 28.4, longitude: 77.5 },
    deliveryAddress: { addressLine1: 'Flat 1' }, timestamps: {}, ...options.delivery,
  };
  const tree = ActiveDeliveryView({
    delivery,
    onRefresh: async () => { calls.order.push('refresh'); calls.refreshed += 1; },
    onDelivered: (orderNumber) => { calls.order.push('delivered'); calls.delivered.push(orderNumber); },
  });
  return { all: component.nodes(tree), text: component.textOf(tree), calls };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));
/** The one big button at the bottom. */
const mainButton = (all) => all.find((n) => n.type === 'BigButton' && n.props.height === 64);

test('assigned delivery screen has no accept or reject, and lets the rider give it up before pickup', async () => {
  for (const status of ['accepted', 'at_restaurant']) {
    const { all, text, calls } = load(status);
    assert.match(text, /F24-7/);
    assert.doesNotMatch(text, /accept offer|reject/i);
    const release = all.find((n) => n.props.accessibilityLabel === 'I cannot complete this delivery');
    assert.ok(release, `release control in ${status}`);
    release.props.onPress();
    const [title, , buttons] = calls.alerts[0];
    assert.match(title, /complete this delivery/);
    buttons.find((b) => b.text === 'Give it up').onPress();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(calls.released, 1);
    assert.equal(calls.refreshed, 1);
  }
});

test('a grocery order is labelled and says shop; a food order does not change', () => {
  const grocery = load('accepted', 'grocery').text;
  assert.match(grocery, /Grocery/);
  assert.match(grocery, /SHOP PICKUP/);
  assert.doesNotMatch(grocery, /restaurant|kitchen/i);
  const food = load('accepted').text;
  assert.match(food, /RESTAURANT PICKUP/);
  assert.doesNotMatch(food, /Grocery/);
});

// Same fields as getActiveDeliveriesForRider in backend/src/riders/rider-offers.service.ts.
const pickup = { id: 'out1', name: 'Kulcha Hub', phone: '+919811122001', address: 'Alpha 1 Market', latitude: 28.47, longitude: 77.5 };
const serverDelivery = {
  deliveryId: 'd1', orderId: 'o1', orderNumber: 'F24-7', deliveryStatus: 'accepted', status: 'accepted', orderStatus: 'ready_for_pickup',
  distanceMeters: 600, distanceKm: 0.6, restaurant: pickup, deliveryAddress: { addressLine1: 'Flat 1', latitude: 28.46, longitude: 77.51 },
  customerInstructions: null, timestamps: {},
};

test('the rider sees the pickup name, address, call button and map point from the server reply', async () => {
  const [delivery] = await fetchActive([serverDelivery]);
  const { all, text } = load('accepted', undefined, delivery);
  assert.match(text, /Kulcha Hub/);
  assert.match(text, /Alpha 1 Market/);
  assert.doesNotMatch(text, /Check pickup details below/);
  assert.ok(all.some((n) => n.props.accessibilityLabel === 'Call restaurant'));
  assert.ok(all.some((n) => n.props.accessibilityLabel === 'Directions to Kulcha Hub'));
  const map = all.find((n) => n.props.outletLocation);
  assert.equal(map.props.outletLocation.latitude, 28.47);
});

test('a reply that already says outlet, or an empty one, is left alone', async () => {
  const { restaurant, ...rest } = serverDelivery;
  assert.equal((await fetchActive([{ ...rest, outlet: restaurant }]))[0].outlet, restaurant);
  assert.equal((await fetchActive([])).length, 0);
});

test('after pickup the delivery cannot be given up', () => {
  for (const status of ['picked_up', 'arrived_customer']) {
    const { all } = load(status);
    assert.equal(all.some((n) => n.props.accessibilityLabel === 'I cannot complete this delivery'), false);
  }
});

test('Directions and Call are both 56 high, and Call is left out when there is no number', () => {
  const { all } = load('accepted', undefined, undefined, { delivery: { outlet: { name: 'Kulcha Hub', phone: '1' } } });
  const [directions, call] = ['Directions to Kulcha Hub', 'Call restaurant'].map((label) => all.find((n) => n.props.accessibilityLabel === label));
  // 56 is the default height of the shared button.
  for (const button of [directions, call]) assert.deepEqual([button.type, button.props.height], ['BigButton', undefined]);
  assert.equal(load('picked_up').all.some((n) => n.props.accessibilityLabel === 'Call customer'), false);
});

test('the main button names the next step in plain words', () => {
  const title = (status) => mainButton(load(status).all).props.title;
  assert.deepEqual(['accepted', 'at_restaurant', 'picked_up', 'arrived_customer'].map(title), [
    'Confirm arrival at restaurant', 'Confirm food picked up', 'Confirm arrival at customer', 'Mark delivered',
  ]);
});

test('the screen refreshes only after the server accepts a step', async () => {
  const { all, calls } = load('accepted');
  mainButton(all).props.onPress();
  await settled();
  assert.deepEqual(calls.order, ['arrived', 'refresh']);
});

test('a refused step changes nothing and says why', async () => {
  const states = [];
  const { all, calls } = load('at_restaurant', undefined, undefined, { fails: true, react: component.recordingReact(states) });
  mainButton(all).props.onPress();
  await settled();
  assert.deepEqual(calls.order, ['pickup']);
  assert.equal(calls.shaken, 1);
  assert.ok(states.includes('No network'));
  assert.equal(states.at(-1), false, 'the button is ready again');
});

test('delivered is asked once, and announced only after the server closed the order', async () => {
  const { all, calls } = load('arrived_customer');
  mainButton(all).props.onPress();
  assert.deepEqual(calls.order, []);
  const [title, , buttons] = calls.alerts[0];
  assert.match(title, /delivered/);
  buttons.find((b) => b.text === 'Mark delivered').onPress();
  await settled();
  assert.deepEqual(calls.order, ['complete', 'delivered', 'refresh']);
  assert.deepEqual(calls.delivered, ['F24-7']);

  const failed = load('arrived_customer', undefined, undefined, { fails: true });
  mainButton(failed.all).props.onPress();
  failed.calls.alerts[0][2][1].onPress();
  await settled();
  assert.deepEqual(failed.calls.delivered, []);
});

test('items, note and connection are shown only when there is something to say', () => {
  const plain = load('accepted').text;
  assert.doesNotMatch(plain, /×|Note from the customer|Reconnecting|km/);
  const full = load('accepted', undefined, undefined, { isConnected: false, delivery: { customerInstructions: 'Ring twice', items: [{ name: 'Kulcha', quantity: 2 }] } }).text;
  assert.match(full, /Reconnecting/);
  assert.match(full, /Note from the customer.*Ring twice/);
  assert.match(full, /2×.*Kulcha/);
});
