import { Platform } from 'react-native';
import { apiRequest } from '../api/client';
import { USE_MOCK_DATA } from '../api/mockData';

function getConstantsModule(): typeof import('expo-constants').default | null {
  try {
    const mod = require('expo-constants');
    return mod?.default ?? mod ?? null;
  } catch {
    return null;
  }
}

function getNotificationsModule(): typeof import('expo-notifications') {
  return require('expo-notifications') as typeof import('expo-notifications');
}

export function resolveEasProjectId(): string | null {
  const Constants = getConstantsModule();
  const candidate =
    Constants?.expoConfig?.extra?.eas?.projectId ??
    Constants?.easConfig?.projectId;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

class CustomerNotificationService {
  private pushToken: string | null = null;
  private isConfigured = false;
  private registeredUserId: string | null = null;
  private notificationListener: { remove: () => void } | null = null;
  private responseListener: { remove: () => void } | null = null;

  public async initialize(): Promise<void> {
    if (this.isConfigured || Platform.OS === 'web') return;

    try {
      const Notifications = getNotificationsModule();
      Notifications.setNotificationHandler({
        handleNotification: async () => ({
          shouldShowAlert: true,
          shouldShowBanner: true,
          shouldShowList: true,
          shouldPlaySound: true,
          shouldSetBadge: false,
        }),
      });

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('fleet24-orders', {
          name: 'Order Updates',
          description: 'Live order confirmation, preparation, pickup, and delivery updates.',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
          enableVibrate: true,
        });
      }

      this.notificationListener = Notifications.addNotificationReceivedListener(() => {
        // Keep foreground presentation clean; real-time screen refreshes via WebSocket/API.
      });

      this.responseListener = Notifications.addNotificationResponseReceivedListener(() => {
        // Notification tap handler hook for future deep-linking.
      });

      this.isConfigured = true;
    } catch (err: any) {
      console.warn('[CustomerNotifications] Initialization warning:', err?.message || err);
    }
  }

  public async registerForPushNotifications(userId?: string | null): Promise<string | null> {
    if (Platform.OS === 'web' || USE_MOCK_DATA) return null;
    if (userId && this.registeredUserId === userId && this.pushToken) {
      return this.pushToken;
    }

    const projectId = resolveEasProjectId();
    if (!projectId) {
      console.warn(
        '[CustomerNotifications] Expo EAS projectId missing in app.json (extra.eas.projectId). Skipping push registration.',
      );
      return null;
    }

    try {
      const Notifications = getNotificationsModule();
      await this.initialize();

      const { status: existingStatus } = await Notifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await Notifications.requestPermissionsAsync();
        finalStatus = status;
      }

      if (finalStatus !== 'granted') {
        return null;
      }

      const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
      const token = typeof tokenRes?.data === 'string' ? tokenRes.data.trim() : '';
      if (!token) return null;

      const platform: 'android' | 'ios' = Platform.OS === 'ios' ? 'ios' : 'android';
      await apiRequest('/users/device-token', {
        method: 'POST',
        body: JSON.stringify({
          token,
          appRole: 'customer',
          platform,
        }),
      });

      this.pushToken = token;
      this.registeredUserId = userId ?? null;
      return token;
    } catch (err: any) {
      console.warn('[CustomerNotifications] Registration warning:', err?.message || err);
      return null;
    }
  }

  public async unregisterPushNotifications(): Promise<void> {
    if (Platform.OS !== 'web' && !USE_MOCK_DATA) {
      try {
        const params = new URLSearchParams({ appRole: 'customer' });
        if (this.pushToken) {
          params.set('token', this.pushToken);
        }
        await apiRequest(`/users/device-token?${params.toString()}`, {
          method: 'DELETE',
        });
      } catch {
        // Unregister must never block logout
      }
    }

    this.pushToken = null;
    this.registeredUserId = null;

    if (this.notificationListener) {
      this.notificationListener.remove();
      this.notificationListener = null;
    }
    if (this.responseListener) {
      this.responseListener.remove();
      this.responseListener = null;
    }
    this.isConfigured = false;
  }

  public getPushToken(): string | null {
    return this.pushToken;
  }
}

export const customerNotificationService = new CustomerNotificationService();
