const { existsSync, readFileSync } = require('node:fs');
const { dirname, join, resolve } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

// Mocked UI: the real source files run with a minimal fake React. It is not a device or native render.
// Effects do not run, and state keeps its first value.
const animated = { interpolate: () => 0, setValue() {}, addListener() {} };
const animation = { start() {}, stop() {} };
const native = {
  ...Object.fromEntries(['View', 'Text', 'ScrollView', 'FlatList', 'Modal', 'TextInput', 'Switch', 'Image', 'RefreshControl', 'ActivityIndicator', 'KeyboardAvoidingView', 'TouchableOpacity', 'Pressable', 'TouchableWithoutFeedback'].map((name) => [name, name])),
  Animated: {
    View: 'View',
    Value: function Value() { return animated; },
    ...Object.fromEntries(['timing', 'spring', 'sequence', 'parallel', 'loop'].map((name) => [name, () => animation])),
    add: () => animated,
  },
  Easing: { out: (f) => f, in: (f) => f, inOut: (f) => f, cubic() {}, quad() {} },
  StyleSheet: { create: (styles) => styles, absoluteFill: {}, hairlineWidth: 1 },
  Platform: { OS: 'android', select: (values) => values.android ?? values.default },
  PanResponder: { create: () => ({ panHandlers: {} }) },
  AccessibilityInfo: {},
  Alert: { alert() {} },
  Linking: {},
  Vibration: { vibrate() {} },
};

function harness({ width = 360, mocks = {} } = {}) {
  const React = {
    createElement: (type, props, ...children) => ({ type, props: { ...props, ...(children.length ? { children } : {}) } }),
    Fragment: 'Fragment',
    useState: (initial) => {
      const value = typeof initial === 'function' ? initial() : initial;
      return [value, () => {}];
    },
    useRef: (current) => ({ current }),
    useMemo: (make) => make(),
    useCallback: (callback) => callback,
    useEffect() {},
    useLayoutEffect() {},
  };
  const packages = {
    react: { ...React, default: React },
    'react-native': { ...native, useWindowDimensions: () => ({ width, height: 800, fontScale: 1 }) },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: 'View' },
    ...mocks,
  };
  const loaded = {};

  function load(path) {
    const file = [path, `${path}.ts`, `${path}.tsx`].find((name) => /\.tsx?$/.test(name) && existsSync(name));
    if (!file) throw Error(`No source for ${path}`);
    if (loaded[file]) return loaded[file];
    const exports = (loaded[file] = {});
    const { outputText } = ts.transpileModule(readFileSync(file, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.React, esModuleInterop: true },
    });
    vm.runInNewContext(outputText, {
      exports, console, setTimeout, clearTimeout, setInterval, clearInterval,
      require: (name) => {
        const mock = packages[name] ?? packages[name.split('/').pop()];
        if (mock) return mock;
        if (!name.startsWith('.')) throw Error(`No mock for ${name}`);
        return load(resolve(dirname(file), name));
      },
    }, { filename: file });
    return exports;
  }
  return { load: (path) => load(join(__dirname, '..', path)) };
}

/** Every element on screen, with the components opened up. */
function nodes(node) {
  if (Array.isArray(node)) return node.flatMap(nodes);
  if (!node || typeof node !== 'object') return [];
  if (typeof node.type === 'function') return nodes(node.type(node.props));
  return [node, ...nodes(node.props.children)];
}

const ownText = (node) => (Array.isArray(node) ? node.map(ownText).join('') : typeof node === 'string' || typeof node === 'number' ? String(node) : '');
const textOf = (tree) => nodes(tree).filter((node) => node.type === 'Text').map((node) => ownText(node.props.children)).join(' | ');
/** Anything that can be tapped, by its spoken name. */
const buttons = (tree) => nodes(tree).filter((node) => node.props.onPress).map((node) => node.props.accessibilityLabel).filter(Boolean);

module.exports = { harness, nodes, textOf, buttons };
