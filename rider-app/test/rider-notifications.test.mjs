import test from 'node:test';
import assert from 'node:assert/strict';
import { RiderPushCoordinator } from '../src/services/pushRegistration.ts';

test('skips remote registration when EAS projectId is absent (never falls back to native token)', async () => {
  const coord = new RiderPushCoordinator();
  let registered = false;

  const token = await coord.registerForPushNotifications({
    platformOs: 'android',
    constants: { expoConfig: { extra: {} } },
    getPermissionsAsync: async () => ({ status: 'granted' }),
    requestPermissionsAsync: async () => ({ status: 'granted' }),
    getExpoPushTokenAsync: async () => ({ data: 'ExponentPushToken[unexpected]' }),
    registerDeviceToken: async () => {
      registered = true;
    },
    unregisterDeviceToken: async () => {},
  });

  assert.equal(token, null);
  assert.equal(registered, false);
});

test('always unregisters backend token on logout even when in-memory token is null and preserves foreground dedupe', async () => {
  const coord = new RiderPushCoordinator();
  let unregCalls = 0;

  // Cold start without registered memory token: logout must still unregister server-side
  await coord.unregisterPushNotifications({
    unregisterDeviceToken: async () => {
      unregCalls += 1;
    },
  });
  assert.equal(unregCalls, 1);

  coord.setActiveForegroundOffer('order-101');
  assert.equal(coord.isOfferActiveInForeground('order-101'), true);
  assert.equal(coord.isOfferActiveInForeground('order-999'), false);
});
