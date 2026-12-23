const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync, readdirSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');
const { backAction, BACK_AGAIN_MS } = require('../src/utils/backPress.ts');

const src = join(__dirname, '../src');
const press = (over) => backAction({ tab: 'home', isDelivering: false, lastPress: 0, now: 1_000_000, ...over });

test('back goes Home from another tab, also during a delivery', () => {
  assert.equal(press({ tab: 'earnings' }), 'home');
  assert.equal(press({ tab: 'account', isDelivering: true, lastPress: 999_900 }), 'home');
});

test('back never leaves the app during a delivery without a second press', () => {
  assert.equal(press({ isDelivering: true }), 'ask');
  assert.equal(press({ isDelivering: true, lastPress: 1_000_000 - BACK_AGAIN_MS - 1 }), 'ask');
  assert.equal(press({ isDelivering: true, lastPress: 1_000_000 - 500 }), 'leave');
  assert.equal(press(), 'leave');
});

/** Runs one component file with a fake React; children stay in the tree, nothing is rendered natively. */
function load(file, dependencies) {
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {}, useMemo: (make) => make(), useRef: (current) => ({ current }), Fragment: 'Fragment',
  };
  const all = { react: { ...React, default: React }, ...dependencies };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(join(src, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText,
    { exports, setTimeout, clearTimeout, require: (name) => { if (!(name in all)) throw Error(name); return all[name]; } },
  );
  return exports;
}
const nodes = (n) => (!n || typeof n !== 'object' ? [] : [n, ...[n.children].flat(Infinity).flatMap(nodes)]);

const style = { '../../theme/appStyles': { appStyles: (value) => value }, '../../theme/tokens': { colors: {}, spacing: {}, borderRadius: {}, elevation: {} } };

test('the confirm sheet offers the safe choice last, and falls back to a system dialog', () => {
  const alerts = [];
  const { confirm, ConfirmSheet } = load('components/ui/ConfirmSheet.tsx', {
    'react-native': { Alert: { alert: (...args) => alerts.push(args) }, Text: 'Text' },
    './Button': { Button: 'Button' }, './BottomSheet': { BottomSheet: 'BottomSheet' }, ...style,
  });
  let confirmed = 0;
  let closed = 0;
  const request = { title: 'Mark as delivered?', message: 'Only after the handover.', confirmLabel: 'Mark delivered', onConfirm: () => { confirmed += 1; } };
  const sheet = ConfirmSheet({ request, visible: true, onClose: () => { closed += 1; } });
  const buttons = nodes(sheet.props.footer).filter((n) => n.type === 'Button');
  assert.deepEqual(buttons.map((b) => b.props.title), ['Mark delivered', 'Cancel']);
  buttons[1].props.onPress();
  assert.deepEqual([confirmed, closed], [0, 1]);
  buttons[0].props.onPress();
  assert.deepEqual([confirmed, closed], [1, 2]);

  // While the sheet is sliding away a second tap does nothing.
  const leaving = ConfirmSheet({ request, visible: false, onClose: () => {} });
  nodes(leaving.props.footer).find((n) => n.props.title === 'Mark delivered').props.onPress();
  assert.equal(confirmed, 1);

  confirm(request);
  assert.deepEqual(Array.from(alerts[0][2], (choice) => choice.text), ['Cancel', 'Mark delivered']);
});

test('a sheet claims the touch at its start, so it can be dragged on Android', () => {
  assert.match(readFileSync(join(src, 'components/ui/BottomSheet.tsx'), 'utf8'), /onStartShouldSetPanResponder: \(\) => true/);
});

test('buttons are at least 56 high and tell assistive technology when they are busy', () => {
  const { Button } = load('components/ui/Button.tsx', {
    'react-native': { ActivityIndicator: 'Spinner', Text: 'Text', View: 'View' },
    '@expo/vector-icons': { Ionicons: 'Icon' }, './PressableScale': { PressableScale: 'PressableScale' }, ...style,
  });
  const button = Button({ title: 'Directions', onPress: () => {}, loading: true });
  assert.ok(button.props.style.some((s) => s && s.minHeight === 56));
  assert.equal(button.props.disabled, true);
  assert.equal(button.props.accessibilityState.busy, true);
});

test('native animations only: nothing in the app animates on the JavaScript side', () => {
  const files = readdirSync(src, { recursive: true }).filter((name) => name.endsWith('.tsx'));
  for (const file of files) assert.doesNotMatch(readFileSync(join(src, file), 'utf8'), /useNativeDriver: false/, file);
});
