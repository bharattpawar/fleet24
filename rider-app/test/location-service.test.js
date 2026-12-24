const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { join } = require('node:path');
const ts = require('typescript');

// Execute the real service with native/network boundaries replaced, not a duplicate tracker.
function loadService(overrides = {}) {
  const sent = [];
  const location = { getForegroundPermissionsAsync: async () => ({ status: 'granted' }),
    hasServicesEnabledAsync: async () => true, getBackgroundPermissionsAsync: async () => ({ status: 'denied' }),
    requestBackgroundPermissionsAsync: async () => ({ status: 'denied' }),
    hasStartedLocationUpdatesAsync: async () => false, stopLocationUpdatesAsync: async () => {},
    ...overrides.location };
  const modules = {
    'react-native': { Platform: { OS: 'android' }, Alert: { alert: (_a, _b, buttons) => buttons[0].onPress() } },
    'expo-location': location,
    '../api/riderApi': { riderApi: { updateLocation: async update => { sent.push(update); return overrides.send?.(update); } } },
    './locationConstants': { FLEET24_RIDER_BACKGROUND_LOCATION: 'test-location' },
    '../api/serviceZones': {}, '../utils/serviceZones': {},
  };
  const exports = {};
  const source = fs.readFileSync(join(__dirname, '../src/services/locationService.ts'), 'utf8');
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(js, { exports, require: name => { if (!(name in modules)) throw Error(name); return modules[name]; },
    __DEV__: false, console: { ...console, warn() {} }, Date, setTimeout, clearTimeout, setInterval, clearInterval });
  return { service: exports.riderLocationService, sent, location };
}
const fix = extra => ({ latitude: 28.48, longitude: 77.5, capturedAt: new Date().toISOString(), ...extra });

test('failed upload does not advance throttle; next stationary fix retries immediately', async () => {
  let attempts = 0;
  const { service, sent } = loadService({ send: () => { if (++attempts === 1) throw Error('offline'); } });
  await service.handleBackgroundLocation(fix());
  await service.handleBackgroundLocation(fix());
  assert.equal(sent.length, 2);
});
test('rejects stale/invalid GPS and normalizes unavailable Android speed/heading', async () => {
  const { service, sent } = loadService();
  await service.handleBackgroundLocation(fix({ capturedAt: new Date(Date.now() - 120000).toISOString() }));
  assert.equal(service.getStatus(), 'stale');
  await service.handleBackgroundLocation(fix({ latitude: NaN }));
  assert.equal(sent.length, 0);
  await service.handleBackgroundLocation(fix({ heading: -1, speed: -1 }));
  assert.equal(sent[0].heading, null);
  assert.equal(sent[0].speed, null);
});

test('an older foreground/background fix cannot move the rider marker backwards', async () => {
  const { service } = loadService();
  const latest = fix();
  await service.handleBackgroundLocation(latest);
  await service.handleBackgroundLocation(fix({ latitude: 28.47, capturedAt: new Date(Date.parse(latest.capturedAt) - 10000).toISOString() }));
  assert.equal(service.getLastKnownLocation().latitude, latest.latitude);
});
test('denied background permission never starts the native task', async () => {
  let started = false;
  const { service } = loadService({ location: { startLocationUpdatesAsync: async () => { started = true; } } });
  assert.equal(await service.startNativeBackgroundTracking(), false);
  assert.equal(started, false);
});
test('cached native GPS older than a minute is not presented as a fresh fix', async () => {
  const { service } = loadService({ location: { Accuracy: { Balanced: 1 },
    getCurrentPositionAsync: async () => { throw Error('timeout'); },
    getLastKnownPositionAsync: async () => ({ timestamp: Date.now() - 120000, coords: { latitude: 28.48, longitude: 77.5 } }),
  } });
  assert.equal(await service.getCurrentPosition(), null);
  assert.equal(service.getStatus(), 'error');
});
test('a watch that finishes starting after going offline is removed', async () => {
  let finishWatch;
  let removed = false;
  const { service } = loadService({ location: { Accuracy: { Balanced: 1 },
    getCurrentPositionAsync: async () => { throw Error('unavailable'); }, getLastKnownPositionAsync: async () => null,
    watchPositionAsync: () => new Promise(resolve => { finishWatch = resolve; }),
  } });
  const starting = service.startTracking();
  while (!finishWatch) await new Promise(resolve => setImmediate(resolve));
  service.stopTracking();
  finishWatch({ remove() { removed = true; } });
  assert.equal(await starting, false);
  assert.equal(removed, true);
});

test('parallel tracking starts share one watch and a watch failure is reported', async () => {
  let watches = 0;
  const { service } = loadService({ location: { Accuracy: { Balanced: 1 },
    getCurrentPositionAsync: async () => { throw Error('unavailable'); }, getLastKnownPositionAsync: async () => null,
    watchPositionAsync: async () => { watches++; throw Error('native start failed'); },
  } });
  assert.deepEqual(await Promise.all([service.startTracking(), service.startTracking()]), [false, false]);
  assert.equal(watches, 1);
  assert.equal(service.getStatus(), 'error');
});

test('a background tick sends the newest fix, and a hung upload does not block later ones for good', async () => {
  let position = { timestamp: Date.now(), coords: { latitude: 28.48, longitude: 77.5 } };
  const { service, sent } = loadService({ location: { Accuracy: { High: 4 }, getLastKnownPositionAsync: async () => position } });
  await service.reportFromBackground();
  assert.equal(sent.length, 0, 'nothing is sent while the rider is offline');
  service.isTracking = true;
  await service.reportFromBackground();
  assert.equal(sent.length, 1);

  service.sendingLocation = true;
  service.sendingSinceMs = Date.now();
  position = { timestamp: Date.now(), coords: { latitude: 28.49, longitude: 77.5 } };
  await service.reportFromBackground();
  assert.equal(sent.length, 1, 'one upload at a time');
  service.sendingSinceMs = Date.now() - 60000;
  await service.reportFromBackground();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].latitude, 28.49);
});

test('the phone is asked for location only when the permission is missing', async () => {
  let asked = 0;
  const requestForegroundPermissionsAsync = async () => { asked += 1; return { status: 'granted', canAskAgain: true }; };
  await loadService({ location: { requestForegroundPermissionsAsync } }).service.requestForegroundPermission();
  assert.equal(asked, 0);
  const missing = loadService({ location: { requestForegroundPermissionsAsync, getForegroundPermissionsAsync: async () => ({ status: 'undetermined' }) } });
  assert.equal((await missing.service.requestForegroundPermission()).status, 'granted');
  assert.equal(asked, 1);
});
