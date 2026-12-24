import { useEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { notificationTarget, type NotificationTarget } from '../services/notificationLink';

/**
 * Runs `open` when the customer taps a notification, also when that tap started the app.
 * Waits until `ready`, so the page is not replaced by what the app restores at start.
 */
export function useNotificationTap(ready: boolean, open: (target: NotificationTarget) => void) {
  const latest = useRef(open);
  latest.current = open;
  const handled = useRef('');

  useEffect(() => {
    if (!ready || Platform.OS === 'web') return;
    const Notifications = require('expo-notifications') as typeof import('expo-notifications');
    const handle = (response: import('expo-notifications').NotificationResponse) => {
      // The last tap is remembered by the phone; without this it would open again at the next start.
      Notifications.clearLastNotificationResponse();
      const { identifier } = response.notification.request;
      if (handled.current === identifier) return;
      handled.current = identifier;
      const target = notificationTarget(response.notification.request.content.data);
      if (target) latest.current(target);
    };
    const subscription = Notifications.addNotificationResponseReceivedListener(handle);
    const first = Notifications.getLastNotificationResponse();
    if (first) handle(first);
    return () => subscription.remove();
  }, [ready]);
}
