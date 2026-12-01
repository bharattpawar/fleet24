const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

test('native map places real coordinates and never invents missing rider/customer pins', () => {
  const React = { createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useEffect() {}, useRef: () => ({ current: null }) };
  const dependencies = {
    react: { ...React, default: React },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', StyleSheet: { absoluteFill: {} }, Platform: { OS: 'android' } },
    'react-native-maps': { default: 'Map', Marker: 'Marker', PROVIDER_GOOGLE: 'google' },
    '@expo/vector-icons': { Ionicons: 'Icon' }, '../theme/appStyles': { appStyles: value => value },
    '../utils/address': require('node:module').createRequire(__filename)('../src/utils/address.ts'),
  };
  const exports = {};
  const source = readFileSync(join(__dirname, '../src/components/RiderMap.native.tsx'), 'utf8');
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText,
    { exports, require: name => { if (!dependencies[name]) throw Error(name); return dependencies[name]; } });
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...(tree.children || []).flat(Infinity).flatMap(nodes)];
  const tree = exports.RiderMap({ isOnline: true, gpsStatus: 'active',
    riderLocation: { latitude: 28.48, longitude: 77.5 }, outletLocation: { latitude: 28.49, longitude: 77.51 } });
  const markers = nodes(tree).filter(node => node.type === 'Marker');
  assert.equal(markers.length, 2);
  assert.equal(markers[0].props.coordinate.latitude, 28.48);
  assert.equal(markers[1].props.coordinate.longitude, 77.51);
  const empty = exports.RiderMap({ isOnline: false, riderLocation: { latitude: NaN, longitude: 77.5 } });
  assert.equal(nodes(empty).filter(node => node.type === 'Marker').length, 0);
  assert.equal(nodes(empty).filter(node => node.type === 'Map').length, 0);
});
