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

export interface RiderPushRegistrationDeps {
  platformOs: string;
  constants: ExpoProjectIdSource | null | undefined;
  getPermissionsAsync: () => Promise<{ status: string }>;
  requestPermissionsAsync: () => Promise<{ status: string }>;
  getExpoPushTokenAsync: (options: { projectId: string }) => Promise<{ data?: string }>;
  registerDeviceToken: (token: string, platform: 'android' | 'ios') => Promise<unknown>;
  unregisterDeviceToken: () => Promise<unknown>;
  logWarn?: (message: string) => void;
}

export class RiderPushCoordinator {
  private devicePushToken: string | null = null;
  private activeForegroundOfferId: string | null = null;

  public async registerForPushNotifications(
    deps: RiderPushRegistrationDeps,
  ): Promise<string | null> {
    if (deps.platformOs === 'web') return null;

    const projectId = resolveEasProjectId(deps.constants);
    if (!projectId) {
      deps.logWarn?.(
        '[NotificationService] Expo EAS projectId is not configured in app.json (extra.eas.projectId). Skipping remote push registration.',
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
      deps.logWarn?.('[NotificationService] Push notification permissions not granted by user.');
      return null;
    }

    const tokenRes = await deps.getExpoPushTokenAsync({ projectId });
    const pushToken = typeof tokenRes?.data === 'string' ? tokenRes.data.trim() : '';
    if (!pushToken) return null;

    this.devicePushToken = pushToken;
    const platform: 'android' | 'ios' = deps.platformOs === 'ios' ? 'ios' : 'android';
    await deps.registerDeviceToken(pushToken, platform);
    return pushToken;
  }

  public async unregisterPushNotifications(
    deps: Pick<RiderPushRegistrationDeps, 'unregisterDeviceToken' | 'logWarn'>,
  ): Promise<void> {
    try {
      await deps.unregisterDeviceToken();
    } catch (err: any) {
      deps.logWarn?.(`[NotificationService] Unregister token error: ${err?.message || err}`);
    } finally {
      this.devicePushToken = null;
    }
  }

  public setActiveForegroundOffer(orderId: string | null): void {
    this.activeForegroundOfferId = orderId;
  }

  public isOfferActiveInForeground(orderId?: string): boolean {
    if (!orderId || !this.activeForegroundOfferId) return false;
    return this.activeForegroundOfferId === orderId;
  }

  public getDevicePushToken(): string | null {
    return this.devicePushToken;
  }
}
