import { requireOptionalNativeModule } from 'expo';

/**
 * The floating Fleet24 button that shows while an online rider uses another app. Phones that freeze
 * background apps leave an app with a floating window alone, so location updates keep going.
 * Android only; everywhere else these calls do nothing.
 */
interface RiderBubbleModule {
  hasPermission(): boolean;
  openPermissionSettings(): void;
  setEnabled(enabled: boolean): void;
}

const native = requireOptionalNativeModule<RiderBubbleModule>('RiderBubble');

export const riderBubble = {
  isSupported: native !== null,
  hasPermission: (): boolean => native?.hasPermission() ?? false,
  openPermissionSettings: (): void => native?.openPermissionSettings(),
  setEnabled: (enabled: boolean): void => native?.setEnabled(enabled),
};
