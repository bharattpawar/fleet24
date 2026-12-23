import { NativeModule, requireOptionalNativeModule } from 'expo';

/**
 * The floating Fleet24 button that shows while an online rider uses another app. Phones that freeze
 * background apps leave an app with a floating window alone, so location updates keep going.
 * Android only; everywhere else these calls do nothing.
 */
declare class RiderBubbleModule extends NativeModule<{ onTick: () => void }> {
  hasPermission(): boolean;
  openPermissionSettings(): void;
  setMode(intervalMs: number, isDelivering: boolean): void;
}

const native = requireOptionalNativeModule<RiderBubbleModule>('RiderBubble');

export const riderBubble = {
  isSupported: native !== null,
  hasPermission: (): boolean => native?.hasPermission() ?? false,
  openPermissionSettings: (): void => native?.openPermissionSettings(),
  /** `off` hides the button. Otherwise it shows, and ticks run, whenever the app is in the background. */
  setMode: (mode: 'off' | 'online' | 'delivering'): void =>
    native?.setMode(mode === 'off' ? 0 : mode === 'delivering' ? 5000 : 30000, mode === 'delivering'),
  onBackgroundTick: (listener: () => void): (() => void) => {
    const subscription = native?.addListener('onTick', listener);
    return () => subscription?.remove();
  },
};
