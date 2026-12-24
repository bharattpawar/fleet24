import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

/** Touch feedback is a nicety: nothing here may ever stop a tap, whatever the phone does. */
function play(android: Haptics.AndroidHaptics, ios: () => Promise<void>) {
  if (Platform.OS === 'web') return;
  try {
    void (Platform.OS === 'android' ? Haptics.performAndroidHapticsAsync(android) : ios()).catch(() => {});
  } catch {}
}

/** ADD, + and −. */
export const tapLight = () => play(Haptics.AndroidHaptics.Virtual_Key, () => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light));
/** A tab, a switch or a chip. */
export const select = () => play(Haptics.AndroidHaptics.Clock_Tick, () => Haptics.selectionAsync());
/** An order placed or delivered, a coupon accepted. */
export const success = () => play(Haptics.AndroidHaptics.Confirm, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
/** Something that could not be done. */
export const warn = () => play(Haptics.AndroidHaptics.Reject, () => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
