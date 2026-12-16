import test from 'node:test';
import assert from 'node:assert/strict';
import { RestaurantPushCoordinator } from '../src/services/pushRegistration.ts';

test('skips remote Expo registration gracefully when projectId is absent', async () => {
  const coord = new RestaurantPushCoordinator();
  let calledGetToken = false;
  let registered = false;

  const token = await coord.registerForPushNotifications({
    platformOs: 'android',
    constants: { expoConfig: { extra: {} } },
    getPermissionsAsync: async () => ({ status: 'granted' }),
    requestPermissionsAsync: async () => ({ status: 'granted' }),
    getExpoPushTokenAsync: async () => {
      calledGetToken = true;
      return { data: 'ExponentPushToken[should-not-run]' };
    },
    registerDeviceToken: async () => {
      registered = true;
    },
    unregisterDeviceToken: async () => {},
  });

  assert.equal(token, null);
  assert.equal(calledGetToken, false);
  assert.equal(registered, false);
});

test('registers when projectId is configured, respects sound preference, and unregisters on logout', async () => {
  const coord = new RestaurantPushCoordinator();
  const calls = [];

  const token = await coord.registerForPushNotifications({
    platformOs: 'ios',
    constants: { expoConfig: { extra: { eas: { projectId: 'eas-rest-123' } } } },
    getPermissionsAsync: async () => ({ status: 'granted' }),
    requestPermissionsAsync: async () => ({ status: 'granted' }),
    getExpoPushTokenAsync: async ({ projectId }) => {
      calls.push({ type: 'expo', projectId });
      return { data: 'ExponentPushToken[kitchen-1]' };
    },
    registerDeviceToken: async (tok, platform) => {
      calls.push({ type: 'register', tok, platform });
    },
    unregisterDeviceToken: async () => {},
  });

  assert.equal(token, 'ExponentPushToken[kitchen-1]');
  assert.deepEqual(calls, [
    { type: 'expo', projectId: 'eas-rest-123' },
    { type: 'register', tok: 'ExponentPushToken[kitchen-1]', platform: 'ios' },
  ]);

  coord.setSoundEnabled(false);
  assert.deepEqual(coord.getForegroundBehavior(), {
    shouldShowAlert: true,
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: false,
    shouldSetBadge: false,
  });

  let unregisteredToken = null;
  await coord.unregisterPushNotifications({
    unregisterDeviceToken: async (tok) => {
      unregisteredToken = tok ?? null;
    },
  });
  assert.equal(unregisteredToken, 'ExponentPushToken[kitchen-1]');
  assert.equal(coord.getPushToken(), null);
});
