import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { riderApi } from '../api/riderApi';
import { RiderPushCoordinator } from './pushRegistration';

class RiderNotificationService {
  private readonly coordinator = new RiderPushCoordinator();
  private isConfigured = false;
  private notificationListener: Notifications.EventSubscription | null = null;
  private responseListener: Notifications.EventSubscription | null = null;

  constructor() {
    this.configureNotificationHandler();
  }

  /**
   * Configure global foreground notification behavior.
   * Suppresses audible/visual notification if Socket.IO already delivered the same offer in the foreground.
   */
  private configureNotificationHandler(): void {
    if (Platform.OS === 'web') return;

    Notifications.setNotificationHandler({
      handleNotification: async (notification) => {
        const data = notification.request.content.data;
        const orderId = (data?.orderId as string) || '';

        const isDuplicateForeground = this.isOfferActiveInForeground(orderId);

        return {
          shouldShowAlert: !isDuplicateForeground,
          shouldPlaySound: !isDuplicateForeground,
          shouldSetBadge: false,
          shouldShowBanner: !isDuplicateForeground,
          shouldShowList: !isDuplicateForeground,
          priority: Notifications.AndroidNotificationPriority.HIGH,
        };
      },
    });
  }

  /**
   * Initialize Android high-importance notification channels and listeners.
   */
  public async initialize(): Promise<void> {
    if (this.isConfigured || Platform.OS === 'web') return;

    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('fleet24-offers', {
          name: 'Delivery Offers',
          description: 'High-priority notifications for new incoming delivery offers and dispatch updates.',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: '#193B2C',
          enableLights: true,
          enableVibrate: true,
          sound: 'default',
        });
        await Notifications.setNotificationChannelAsync('fleet24-news', {
          name: 'Fleet24 News',
          description: 'Messages from the Fleet24 team.',
          importance: Notifications.AndroidImportance.HIGH,
          sound: 'default',
        });
      }

      this.notificationListener = Notifications.addNotificationReceivedListener((notification) => {
        console.log('[NotificationService] Notification received:', notification.request.content.title);
      });

      this.responseListener = Notifications.addNotificationResponseReceivedListener((response) => {
        const orderId = response.notification.request.content.data?.orderId;
        console.log('[NotificationService] User interacted with notification:', { orderId });
      });

      this.isConfigured = true;
    } catch (err: any) {
      console.warn('[NotificationService] Initialization error:', err?.message || err);
    }
  }

  /**
   * Request push notification permission and register Expo push token with backend.
   */
  public async registerForPushNotifications(): Promise<string | null> {
    try {
      return await this.coordinator.registerForPushNotifications({
        platformOs: Platform.OS,
        constants: Constants,
        getPermissionsAsync: () => Notifications.getPermissionsAsync(),
        requestPermissionsAsync: () => Notifications.requestPermissionsAsync(),
        getExpoPushTokenAsync: (options) => Notifications.getExpoPushTokenAsync(options),
        registerDeviceToken: (token, platform) => riderApi.registerDeviceToken(token, platform),
        unregisterDeviceToken: () => riderApi.unregisterDeviceToken(),
        logWarn: (msg) => console.warn(msg),
      });
    } catch (err: any) {
      console.warn('[NotificationService] Push registration warning:', err?.message || err);
      return null;
    }
  }

  /**
   * Invalidate and unregister token upon rider logout, even across app restarts when memory token is null.
   */
  public async unregisterPushNotifications(): Promise<void> {
    await this.coordinator.unregisterPushNotifications({
      unregisterDeviceToken: () => riderApi.unregisterDeviceToken(),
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

  public setActiveForegroundOffer(orderId: string | null): void {
    this.coordinator.setActiveForegroundOffer(orderId);
  }

  public isOfferActiveInForeground(orderId?: string): boolean {
    return this.coordinator.isOfferActiveInForeground(orderId);
  }

  public getDevicePushToken(): string | null {
    return this.coordinator.getDevicePushToken();
  }
}

export const riderNotificationService = new RiderNotificationService();
