const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Mocked UI test: the card runs with a minimal fake React. It is not a device or native render.
function load(file) {
  const exports = {};
  const source = readFileSync(join(__dirname, file), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText, { exports });
  return exports;
}

function render(dispatch, props = {}) {
  const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }), Fragment: 'Fragment' };
  const dependencies = {
    react: { ...React, default: React },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner', StyleSheet: {} },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '../theme/tokens': { colors: new Proxy({}, { get: () => '#000' }) },
    '../types': {},
    '../utils/partnerWording': load('../src/utils/partnerWording.ts'),
    '../theme/appStyles': { appStyles: (value) => value },
  };
  const exports = {};
  const source = readFileSync(join(__dirname, '../src/components/KitchenOrderCard.tsx'), 'utf8');
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText,
    { exports, require: (name) => { if (!(name in dependencies)) throw Error(name); return dependencies[name]; } },
  );
  const order = { id: 'o1', orderNumber: 'F24-7', status: 'preparing', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), items: [], dispatch };
  const tree = exports.KitchenOrderCard({ order, mode: 'detail', selected: true, now: Date.now(), ...props });
  const nodes = (n) => (!n || typeof n !== 'object' ? [] : typeof n.type === 'function' ? nodes(n.type(n.props)) : [n, ...[n.children].flat(Infinity).flatMap(nodes)]);
  return nodes(tree).filter((n) => n.type === 'Text').map((n) => [n.children].flat(Infinity).filter((c) => typeof c !== 'object').join('')).join(' | ');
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
