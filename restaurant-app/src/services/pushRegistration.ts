export interface ExpoProjectIdSource {
  expoConfig?: { extra?: { eas?: { projectId?: unknown } } } | null;
  easConfig?: { projectId?: unknown } | null;
}

export function resolveEasProjectId(source?: ExpoProjectIdSource | null): string | null {
  const candidate =
    source?.expoConfig?.extra?.eas?.projectId ??
    source?.easConfig?.projectId;
  if (typeof candidate !== 'string') return null;
  const trimmed = candidate.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export interface RestaurantPushRegistrationDeps {
  platformOs: string;
  constants: ExpoProjectIdSource | null | undefined;
  getPermissionsAsync: () => Promise<{ status: string }>;
  requestPermissionsAsync: () => Promise<{ status: string }>;
  getExpoPushTokenAsync: (options: { projectId: string }) => Promise<{ data?: string }>;
  registerDeviceToken: (token: string, platform: 'android' | 'ios') => Promise<unknown>;
  unregisterDeviceToken: (token?: string | null) => Promise<unknown>;
  logWarn?: (message: string) => void;
}

export class RestaurantPushCoordinator {
  private pushToken: string | null = null;
  private soundEnabled = true;

  public async registerForPushNotifications(
    deps: RestaurantPushRegistrationDeps,
  ): Promise<string | null> {
    if (deps.platformOs === 'web') return null;

    const projectId = resolveEasProjectId(deps.constants);
    if (!projectId) {
      deps.logWarn?.(
        '[RestaurantNotifications] Expo EAS projectId is not configured in app.json (extra.eas.projectId). Skipping remote push registration.',
      );
      return null;
    }

    const { status: existingStatus } = await deps.getPermissionsAsync();
    let finalStatus = existingStatus;
    if (existingStatus !== 'granted') {
      const requested = await deps.requestPermissionsAsync();
      finalStatus = requested.status;
    }
    if (finalStatus !== 'granted') {
      deps.logWarn?.('[RestaurantNotifications] Push notification permissions not granted by user.');
      return null;
    }

    const tokenRes = await deps.getExpoPushTokenAsync({ projectId });
    const pushToken = typeof tokenRes?.data === 'string' ? tokenRes.data.trim() : '';
    if (!pushToken) return null;

    this.pushToken = pushToken;
    const platform: 'android' | 'ios' = deps.platformOs === 'ios' ? 'ios' : 'android';
    await deps.registerDeviceToken(pushToken, platform);
    return pushToken;
  }

  public async unregisterPushNotifications(
    deps: Pick<RestaurantPushRegistrationDeps, 'unregisterDeviceToken' | 'logWarn'>,
  ): Promise<void> {
    try {
      await deps.unregisterDeviceToken(this.pushToken);
    } catch (err: any) {
      deps.logWarn?.(`[RestaurantNotifications] Unregister token error: ${err?.message || err}`);
    } finally {
      this.pushToken = null;
    }
  }

  public setSoundEnabled(enabled: boolean): void {
    this.soundEnabled = Boolean(enabled);
  }

  public isSoundEnabled(): boolean {
    return this.soundEnabled;
  }

  public getForegroundBehavior() {
    return {
      shouldShowAlert: true,
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: this.soundEnabled,
      shouldSetBadge: false,
    };
  }

  public getPushToken(): string | null {
    return this.pushToken;
  }
}
