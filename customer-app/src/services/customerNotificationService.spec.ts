import { customerNotificationService } from './customerNotificationService';

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      extra: {
        eas: {
          projectId: '9af987cb-73e3-4223-bdfd-506adda80909',
        },
      },
    },
  },
}));

jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn().mockResolvedValue(undefined),
  getPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  requestPermissionsAsync: jest.fn().mockResolvedValue({ status: 'granted' }),
  getExpoPushTokenAsync: jest.fn().mockResolvedValue({ data: 'ExponentPushToken[cust-mock-1]' }),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  AndroidImportance: { HIGH: 4 },
}));

jest.mock('../api/client', () => ({
  apiRequest: jest.fn().mockResolvedValue({ success: true }),
}));

import * as Notifications from 'expo-notifications';
import { apiRequest } from '../api/client';

describe('customerNotificationService', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await customerNotificationService.unregisterPushNotifications();
  });

  it('registers customer Expo token using app.json EAS projectId and unregisters cleanly on logout', async () => {
    const token = await customerNotificationService.registerForPushNotifications('cust-user-1');
    expect(token).toBe('ExponentPushToken[cust-mock-1]');
    expect(Notifications.getExpoPushTokenAsync).toHaveBeenCalledWith({
      projectId: '9af987cb-73e3-4223-bdfd-506adda80909',
    });
    expect(apiRequest).toHaveBeenCalledWith('/users/device-token', {
      method: 'POST',
      body: JSON.stringify({
        token: 'ExponentPushToken[cust-mock-1]',
        appRole: 'customer',
        platform: 'android',
      }),
    });

    await customerNotificationService.unregisterPushNotifications();
    expect(apiRequest).toHaveBeenLastCalledWith(
      '/users/device-token?appRole=customer&token=ExponentPushToken%5Bcust-mock-1%5D',
      { method: 'DELETE' },
    );
    expect(customerNotificationService.getPushToken()).toBeNull();
  });
});
