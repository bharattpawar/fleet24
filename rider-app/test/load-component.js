const { readFileSync } = require('node:fs');
const { join, dirname, normalize } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const src = join(__dirname, '../src');

const React = {
  createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {}, useMemo: (make) => make(), useCallback: (fn) => fn, useRef: (current) => ({ current }), Fragment: 'Fragment',
};
/** The same fake, writing down every value a component puts in its state. */
const recordingReact = (states) => ({ ...React, useState: (initial) => [React.useState(initial)[0], (value) => states.push(value)] });

/**
 * Runs one component file with a fake React: elements stay a plain tree and nothing is drawn. It is
 * not a device or native render. An import that is not in `dependencies` throws its name.
 */
function load(file, { react = React, ...dependencies }) {
  const all = { react: { ...react, default: react }, '@expo/vector-icons': { Ionicons: 'Icon' }, ...dependencies };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(readFileSync(join(src, file), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, esModuleInterop: true } }).outputText,
    { exports, setTimeout, clearTimeout, console, require: (name) => { if (!(name in all)) throw Error(name); return all[name]; } },
  );
  return exports;
}

/** The app's own plain TypeScript modules run as they are. */
const real = (from, name) => require(normalize(join(src, dirname(from), `${name}.ts`)));

/** Every element below `tree`. Components written in the same file are opened up. */
function nodes(tree) {
  if (!tree || typeof tree !== 'object') return [];
  if (typeof tree.type === 'function') return nodes(tree.type({ ...tree.props, children: tree.children }));
  return [tree, ...[tree.children].flat(Infinity).flatMap(nodes)];
}

const textOf = (tree) => nodes(tree).filter((n) => n.type === 'Text' || n.type === 'Animated.Text')
  .map((n) => [n.children].flat(Infinity).filter((c) => typeof c === 'string' || typeof c === 'number').join('')).join(' | ');

/** Animated values that are already where they are going. */
class Value {
  constructor(value) { this.value = value; }
  setValue(value) { this.value = value; }
  interpolate() { return 0; }
}
const animation = { start: (done) => done?.({ finished: true }), stop: () => {} };
const reactNative = {
  View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: 'ScrollView', TouchableOpacity: 'Button', ActivityIndicator: 'Spinner',
  Image: 'Image', StyleSheet: { absoluteFill: {} }, Platform: { OS: 'android' },
  Animated: { View: 'Animated.View', Text: 'Animated.Text', Value, timing: () => animation, spring: () => animation, sequence: () => animation, parallel: () => animation, loop: () => animation },
};
const any = new Proxy({}, { get: () => ({}) });
const theme = {
  appStyles: { appStyles: (value) => value },
  tokens: { colors: {}, spacing: {}, borderRadius: {}, elevation: {} },
  motion: { motion: { duration: {}, easing: {}, spring: any, distance: {} }, useReducedMotion: () => false },
};

module.exports = { load, recordingReact, real, nodes, textOf, reactNative, theme };
