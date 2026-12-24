import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { restaurantApi } from '../api/restaurantApi';
import { RestaurantPushCoordinator } from './pushRegistration';

class RestaurantNotificationService {
  private readonly coordinator = new RestaurantPushCoordinator();
  private isConfigured = false;
  private notificationListener: Notifications.EventSubscription | null = null;
  private responseListener: Notifications.EventSubscription | null = null;

  public async initialize(): Promise<void> {
    if (this.isConfigured || Platform.OS === 'web') return;

    try {
      Notifications.setNotificationHandler({
        handleNotification: async () => this.coordinator.getForegroundBehavior(),
      });

      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('fleet24-kitchen', {
          name: 'Kitchen Order Alerts',
          description: 'New incoming customer orders, cancellations, and rider pickup updates.',
          importance: Notifications.AndroidImportance.MAX,
          sound: 'default',
          enableVibrate: true,
        });
        await Notifications.setNotificationChannelAsync('fleet24-news', {
          name: 'Fleet24 News',
          description: 'Messages from the Fleet24 team.',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
        });
      }

      this.notificationListener = Notifications.addNotificationReceivedListener((notification) => {
        console.log('[RestaurantNotifications] Notification received:', notification.request.content.title);
      });

      this.responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
        const orderId = response.notification.request.content.data?.orderId;
        console.log('[RestaurantNotifications] Staff tapped notification:', { orderId });
      });

      this.isConfigured = true;
    } catch (err: any) {
      console.warn('[RestaurantNotifications] Initialization warning:', err?.message || err);
    }
  }

  public async registerForPushNotifications(): Promise<string | null> {
    try {
      await this.initialize();
      return await this.coordinator.registerForPushNotifications({
        platformOs: Platform.OS,
        constants: Constants,
        getPermissionsAsync: () => Notifications.getPermissionsAsync(),
        requestPermissionsAsync: () => Notifications.requestPermissionsAsync(),
        getExpoPushTokenAsync: (options) => Notifications.getExpoPushTokenAsync(options),
        registerDeviceToken: (token, platform) => restaurantApi.registerDeviceToken(token, platform),
        unregisterDeviceToken: (token) => restaurantApi.unregisterDeviceToken(token),
        logWarn: (msg) => console.warn(msg),
      });
    } catch (err: any) {
      console.warn('[RestaurantNotifications] Push registration warning:', err?.message || err);
      return null;
    }
  }

  public async unregisterPushNotifications(): Promise<void> {
    await this.coordinator.unregisterPushNotifications({
      unregisterDeviceToken: (token) => restaurantApi.unregisterDeviceToken(token),
      logWarn: (msg) => console.warn(msg),
    });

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

  public setSoundEnabled(enabled: boolean): void {
    this.coordinator.setSoundEnabled(enabled);
  }

  public getPushToken(): string | null {
    return this.coordinator.getPushToken();
  }
}

export const restaurantNotificationService = new RestaurantNotificationService();
