const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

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

function load(status, vertical, fetched) {
  const calls = { released: 0, refreshed: 0, alerts: [] };
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [initial, () => {}],
    Fragment: 'Fragment',
  };
  const stages = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(join(__dirname, '../src/utils/deliveryStage.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText,
    { exports: stages },
  );
  const dependencies = {
    react: { ...React, default: React },
    'react-native': {
      View: 'View', Text: 'Text', TouchableOpacity: 'Button', ScrollView: 'ScrollView', ActivityIndicator: 'Spinner',
      Linking: { openURL: async () => {} }, Platform: { OS: 'android' }, StyleSheet: {},
      Alert: { alert: (...args) => calls.alerts.push(args) },
    },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '../theme/tokens': { colors: {}, spacing: {}, borderRadius: {} },
    '../api/riderApi': { riderApi: {} },
    './RiderMap': { RiderMap: 'RiderMap' },
    '../utils/deliveryStage': { ...stages, nextDeliveryStep: () => ({ action: 'arrive_restaurant', label: 'ARRIVED' }) },
    '../context/RiderAuthContext': {
      useRiderAuth: () => ({
        refreshProfile: async () => null,
        isSocketConnected: true,
        releaseActiveDelivery: async () => { calls.released += 1; return true; },
      }),
    },
    '../utils/address': { addressDetail: () => '', addressTitle: () => 'Flat 1', directionsUrl: () => null, toCoordinate: () => null },
    '../theme/appStyles': { appStyles: (value) => value },
  };
  const exports = {};
  const source = readFileSync(join(__dirname, '../src/components/ActiveDeliveryView.tsx'), 'utf8');
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText,
    { exports, require: (name) => { if (!dependencies[name]) throw Error(name); return dependencies[name]; } },
  );
  const delivery = fetched ?? {
    orderId: 'o1', orderNumber: 'F24-7', status, vertical, restaurant: { name: 'Kulcha Hub', address: 'Alpha', phone: '1', latitude: 28.4, longitude: 77.5 },
    deliveryAddress: { addressLine1: 'Flat 1' }, timestamps: {},
  };
  const tree = exports.ActiveDeliveryView({ delivery, onRefresh: async () => { calls.refreshed += 1; } });
  const nodes = (n) => (!n || typeof n !== 'object' ? [] : [n, ...[n.children].flat(Infinity).flatMap(nodes)]);
  const all = nodes(tree);
  const text = all.filter((n) => n.type === 'Text').map((n) => [n.children].flat(Infinity).filter((c) => typeof c !== 'object').join('')).join(' | ');
  return { all, text, calls };
}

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
