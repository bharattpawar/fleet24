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
    '../utils/mapsAvailability': { mapsUnavailable: false },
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

test('web RiderMap replaces the schematic preview with Google Maps integration and explicit fallback', () => {
  const source = readFileSync(join(__dirname, '../src/components/RiderMap.tsx'), 'utf8');
  assert.equal(source.includes('Schematic map preview'), false);

  const effects = [];
  const createdMarkers = [];
  const createdPolylines = [];
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useEffect: (fn) => { effects.push(fn); },
    useMemo: (fn) => fn(),
    useRef: (init) => ({ current: init }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
  };
  const fakeMaps = {
    SymbolPath: { CIRCLE: 'CIRCLE' },
    LatLngBounds: class { extend() {} },
    Map: class { setCenter() {} setZoom() {} fitBounds() {} },
    Marker: class { constructor(o) { createdMarkers.push(o); } setMap() {} setPosition() {} setOptions() {} },
    Polyline: class { constructor(o) { createdPolylines.push(o); } setMap() {} },
  };
  const dependencies = {
    react: { ...React, default: React },
    'react-native': { View: 'View', Text: 'Text', TouchableOpacity: 'Button', StyleSheet: { absoluteFill: {} } },
    '@expo/vector-icons': { Ionicons: 'Icon' },
    '../theme/tokens': { colors: { online: '#0f0', error: '#f00', warning: '#fa0', primary: '#24533F', primaryDark: '#193B2C', textPrimary: '#111', textSecondary: '#555' }, spacing: { lg: 16 } },
    '../theme/appStyles': { appStyles: value => value },
    '../utils/address': require('node:module').createRequire(__filename)('../src/utils/address.ts'),
    '../utils/mapsAvailability': { mapsUnavailable: false },
    '../utils/googleMapsWeb': { GOOGLE_MAPS_BROWSER_KEY: 'browser-key', loadGoogleMaps: () => Promise.resolve(fakeMaps) },
  };
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText,
    { exports, window: { google: { maps: fakeMaps } }, require: name => { if (!dependencies[name]) throw Error(name); return dependencies[name]; } },
  );
  const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...(tree.children || []).flat(Infinity).flatMap(nodes)];
  const tree = exports.RiderMap({
    isOnline: true,
    gpsStatus: 'active',
    riderLocation: { latitude: 28.48, longitude: 77.5 },
    outletLocation: { latitude: 28.49, longitude: 77.51, name: 'Kitchen A' },
    customerLocation: { latitude: 28.5, longitude: 77.52, address: 'Block C' },
  });
  const text = nodes(tree).filter(n => n.type === 'Text').map(n => [].concat(n.children).join(' ')).join(' ');
  assert.match(text, /Straight-line path/);

  const invalid = exports.RiderMap({
    isOnline: true,
    riderLocation: { latitude: NaN, longitude: 77.5 },
    outletLocation: { latitude: 0, longitude: 0 },
  });
  const invalidText = nodes(invalid).filter(n => n.type === 'Text').map(n => [].concat(n.children).join(' ')).join(' ');
  assert.match(invalidText, /Waiting for a GPS location/);
  assert.equal(text.includes('Straight-line path') && !invalidText.includes('Straight-line path'), true);

  // When browser key is missing, renders honest unavailable message without faking a schematic
  const noKeyDeps = { ...dependencies, '../utils/googleMapsWeb': { GOOGLE_MAPS_BROWSER_KEY: undefined, loadGoogleMaps: () => Promise.reject(new Error('no key')) } };
  const noKeyExports = {};
  vm.runInNewContext(
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText,
    { exports: noKeyExports, window: {}, require: name => { if (!noKeyDeps[name]) throw Error(name); return noKeyDeps[name]; } },
  );
  const noKeyTree = noKeyExports.RiderMap({ isOnline: true, gpsStatus: 'active', riderLocation: { latitude: 28.48, longitude: 77.5 } });
  const noKeyText = nodes(noKeyTree).filter(n => n.type === 'Text').map(n => [].concat(n.children).join(' ')).join(' ');
  assert.match(noKeyText, /Web map unavailable/);
});
