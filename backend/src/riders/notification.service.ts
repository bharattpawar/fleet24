import { BadRequestException, Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, inArray, ne } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';

export type PushPlatform = 'android' | 'ios' | 'web';
export type UserPushRole = 'customer' | 'restaurant_staff';

export interface RiderNotificationPayload {
  riderId: string;
  orderId: string;
  deliveryId: string;
  type: 'offer_cancelled' | 'delivery_assigned' | 'delivery_completed';
  title: string;
  body: string;
  data?: Record<string, any>;
}

export interface UserPushNotificationPayload {
  userId: string;
  appRole: UserPushRole;
  orderId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, any>;
  channelId?: string;
}

export interface OutletPushNotificationPayload {
  outletId: string;
  orderId: string;
  type: string;
  title: string;
  body: string;
  data?: Record<string, any>;
}

export interface RegisteredDeviceToken {
  token: string;
  platform: PushPlatform;
  updatedAt: Date;
}

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_PUSH_TOKEN_REGEX = /^Expo(nent)?PushToken\[[^\s\]]+\]$/;
const EXPO_CHUNK_SIZE = 100;
const EXPO_REQUEST_TIMEOUT_MS = 5000;
const SENSITIVE_OTP_KEYS = new Set([
  'deliveryotp',
  'delivery_otp',
  'otp',
  'handoverotp',
  'handover_otp',
]);

export function isExpoPushToken(token: unknown): token is string {
  return typeof token === 'string' && EXPO_PUSH_TOKEN_REGEX.test(token.trim());
}

export function maskPushToken(token: string): string {
  const trimmed = token.trim();
  if (trimmed.length <= 22) return `${trimmed.slice(0, 12)}...`;
  return `${trimmed.slice(0, 22)}...`;
}

function sanitizeNotificationData(data?: Record<string, any>): Record<string, any> {
  if (!data || typeof data !== 'object') return {};
  const cleaned: Record<string, any> = {};
  for (const [key, value] of Object.entries(data)) {
    if (SENSITIVE_OTP_KEYS.has(key.toLowerCase())) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      cleaned[key] = sanitizeNotificationData(value);
    } else {
      cleaned[key] = value;
    }
  }
  return cleaned;
}

@Injectable()
export class NotificationService {
  private readonly logger = new Logger(NotificationService.name);

  // Read-through cache for rider tokens. PostgreSQL (rider_device_tokens & user_device_tokens)
  // is the source of truth across restarts and multiple backend instances.
  private readonly deviceTokens = new Map<string, RegisteredDeviceToken>();

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  private assertValidExpoToken(token: string): string {
    const trimmed = typeof token === 'string' ? token.trim() : '';
    if (!isExpoPushToken(trimmed)) {
      throw new BadRequestException(
        'Push token must be a valid Expo push token (ExponentPushToken[...] or ExpoPushToken[...]).',
      );
    }
    return trimmed;
  }

  /**
   * Associate an authenticated rider with an Expo push token.
   * Reassigns ownership if another rider previously held this exact token.
   */
  async registerDeviceToken(
    riderId: string,
    token: string,
    platform: PushPlatform = 'android',
  ): Promise<{ success: boolean; riderId: string }> {
    const trimmedToken = this.assertValidExpoToken(token);
    const updatedAt = new Date();

    const reassigned = await this.db
      .delete(schema.riderDeviceTokens)
      .where(
        and(
          eq(schema.riderDeviceTokens.token, trimmedToken),
          ne(schema.riderDeviceTokens.riderId, riderId),
        ),
      )
      .returning({ riderId: schema.riderDeviceTokens.riderId });

    for (const row of reassigned) {
      this.deviceTokens.delete(row.riderId);
    }

    await this.db
      .insert(schema.riderDeviceTokens)
      .values({ riderId, token: trimmedToken, platform, updatedAt })
      .onConflictDoUpdate({
        target: schema.riderDeviceTokens.riderId,
        set: { token: trimmedToken, platform, updatedAt },
      });

    this.deviceTokens.set(riderId, { token: trimmedToken, platform, updatedAt });
    this.logger.log(
      `[PushNotification] Registered rider token for rider ${riderId} (platform=${platform}, token=${maskPushToken(trimmedToken)})`,
    );
    return { success: true, riderId };
  }

  /**
   * Invalidate and unregister a rider's device push token upon logout.
   */
  async unregisterDeviceToken(riderId: string): Promise<{ success: boolean }> {
    this.deviceTokens.delete(riderId);
    const removed = await this.db
      .delete(schema.riderDeviceTokens)
      .where(eq(schema.riderDeviceTokens.riderId, riderId))
      .returning({ riderId: schema.riderDeviceTokens.riderId });
    if (removed.length > 0) {
      this.logger.log(`[PushNotification] Unregistered device token for rider ${riderId}`);
    }
    return { success: true };
  }

  /**
   * Retrieve active device token for a rider.
   */
  async getDeviceToken(riderId: string): Promise<RegisteredDeviceToken | undefined> {
    const cached = this.deviceTokens.get(riderId);
    if (cached) return cached;
    try {
      const [row] = await this.db
        .select()
        .from(schema.riderDeviceTokens)
        .where(eq(schema.riderDeviceTokens.riderId, riderId))
        .limit(1);
      if (!row) return undefined;
      const device: RegisteredDeviceToken = {
        token: row.token,
        platform: row.platform as PushPlatform,
        updatedAt: row.updatedAt,
      };
      this.deviceTokens.set(riderId, device);
      return device;
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Could not load device token for rider ${riderId}: ${err?.message || err}`,
      );
      return undefined;
    }
  }

  /**
   * Register or reassign a customer / restaurant_staff Expo push token.
   * Keyed by token so the same physical device cleanly transfers ownership across account switches.
   */
  async registerUserDeviceToken(
    userId: string,
    appRole: UserPushRole,
    token: string,
    platform: PushPlatform = 'android',
  ): Promise<{ success: boolean; userId: string; appRole: UserPushRole }> {
    const trimmedToken = this.assertValidExpoToken(token);
    const updatedAt = new Date();

    await this.db
      .insert(schema.userDeviceTokens)
      .values({
        token: trimmedToken,
        userId,
        appRole,
        platform,
        updatedAt,
      })
      .onConflictDoUpdate({
        target: schema.userDeviceTokens.token,
        set: {
          userId,
          appRole,
          platform,
          updatedAt,
        },
      });

    this.logger.log(
      `[PushNotification] Registered ${appRole} token for user ${userId} (platform=${platform}, token=${maskPushToken(trimmedToken)})`,
    );
    return { success: true, userId, appRole };
  }

  /**
   * Remove a specific device token (or all tokens for user/appRole) on logout.
   */
  async unregisterUserDeviceToken(
    userId: string,
    options?: { appRole?: UserPushRole; token?: string },
  ): Promise<{ success: boolean; removedCount: number }> {
    const conditions = [eq(schema.userDeviceTokens.userId, userId)];
    const trimmedToken = options?.token?.trim();
    if (trimmedToken) {
      conditions.push(eq(schema.userDeviceTokens.token, trimmedToken));
    }
    if (options?.appRole) {
      conditions.push(eq(schema.userDeviceTokens.appRole, options.appRole));
    }

    const removed = await this.db
      .delete(schema.userDeviceTokens)
      .where(and(...conditions))
      .returning({ token: schema.userDeviceTokens.token });

    if (removed.length > 0) {
      this.logger.log(
        `[PushNotification] Unregistered ${removed.length} device token(s) for user ${userId} (role=${options?.appRole || 'any'})`,
      );
    }
    return { success: true, removedCount: removed.length };
  }

  /**
   * Fetch distinct Expo tokens owned by one or more users for a specific app role.
   */
  async getUserDeviceTokens(
    userIds: string | string[],
    appRole: UserPushRole,
  ): Promise<Array<{ token: string; userId: string; platform: PushPlatform }>> {
    const ids = [...new Set((Array.isArray(userIds) ? userIds : [userIds]).filter(Boolean))];
    if (ids.length === 0) return [];

    try {
      const rows = await this.db
        .select({
          token: schema.userDeviceTokens.token,
          userId: schema.userDeviceTokens.userId,
          platform: schema.userDeviceTokens.platform,
        })
        .from(schema.userDeviceTokens)
        .where(
          and(
            inArray(schema.userDeviceTokens.userId, ids),
            eq(schema.userDeviceTokens.appRole, appRole),
          ),
        );

      const deduped = new Map<string, { token: string; userId: string; platform: PushPlatform }>();
      for (const row of rows) {
        if (!deduped.has(row.token)) {
          deduped.set(row.token, {
            token: row.token,
            userId: row.userId,
            platform: row.platform as PushPlatform,
          });
        }
      }
      return [...deduped.values()];
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Could not load ${appRole} tokens: ${err?.message || err}`,
      );
      return [];
    }
  }

  /**
   * Purge an invalid/unregistered Expo push token reported by Expo Push API.
   */
  private async purgeDeadToken(token: string): Promise<void> {
    try {
      const removedRiders = await this.db
        .delete(schema.riderDeviceTokens)
        .where(eq(schema.riderDeviceTokens.token, token))
        .returning({ riderId: schema.riderDeviceTokens.riderId });
      for (const row of removedRiders) {
        this.deviceTokens.delete(row.riderId);
      }

      await this.db
        .delete(schema.userDeviceTokens)
        .where(eq(schema.userDeviceTokens.token, token));

      this.logger.warn(
        `[PushNotification] Purged dead DeviceNotRegistered token (${maskPushToken(token)})`,
      );
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Failed to purge dead token (${maskPushToken(token)}): ${err?.message || err}`,
      );
    }
  }

  private async sendExpoPushMessages(
    messages: Array<{
      to: string;
      title: string;
      body: string;
      sound: 'default';
      priority: 'high';
      channelId: string;
      data: Record<string, any>;
      ttl?: number;
    }>,
    contextLabel: string,
  ): Promise<boolean> {
    return (await this.deliverExpoPushMessages(messages, contextLabel)).ok;
  }

  /** Sends in groups of 100 and counts what Expo accepted. `ok` is false when a whole group could not be handed over. */
  private async deliverExpoPushMessages(
    messages: Parameters<NotificationService['sendExpoPushMessages']>[0],
    contextLabel: string,
  ): Promise<{ ok: boolean; sent: number }> {
    const validMessages = messages.filter((msg) => {
      if (!isExpoPushToken(msg.to)) {
        this.logger.warn(
          `[PushNotification] Skipping non-Expo token for ${contextLabel} (${maskPushToken(String(msg.to))})`,
        );
        return false;
      }
      return true;
    });

    if (validMessages.length === 0) return { ok: true, sent: 0 };

    let allSucceeded = true;
    let sent = 0;

    for (let i = 0; i < validMessages.length; i += EXPO_CHUNK_SIZE) {
      const chunk = validMessages.slice(i, i + EXPO_CHUNK_SIZE);
      try {
        const response = await fetch(EXPO_PUSH_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            'Accept-Encoding': 'gzip, deflate',
          },
          signal: AbortSignal.timeout(EXPO_REQUEST_TIMEOUT_MS),
          body: JSON.stringify(chunk),
        });

        if (!response.ok) {
          allSucceeded = false;
          this.logger.warn(
            `[PushNotification] Expo Push HTTP ${response.status} for ${contextLabel}`,
          );
          continue;
        }

        const result: any = await response.json();
        const tickets: any[] = Array.isArray(result?.data)
          ? result.data
          : result?.data
            ? [result.data]
            : [];

        for (let idx = 0; idx < tickets.length; idx++) {
          const ticket = tickets[idx];
          if (ticket?.status === 'ok') sent++;
          if (ticket?.status === 'error') {
            const errorCode = ticket?.details?.error || 'UnknownError';
            const targetToken = chunk[idx]?.to;
            this.logger.warn(
              `[PushNotification] Expo ticket error (${errorCode}) for ${contextLabel} (${targetToken ? maskPushToken(targetToken) : 'unknown'})`,
            );
            if (errorCode === 'DeviceNotRegistered' && targetToken) {
              await this.purgeDeadToken(targetToken);
            }
          }
        }
      } catch (err: any) {
        allSucceeded = false;
        this.logger.warn(
          `[PushNotification] Failed to dispatch Expo push for ${contextLabel}: ${err?.message || err}`,
        );
      }
    }

    return { ok: allSucceeded, sent };
  }

  /**
   * Sends one admin message to many phones of the same app. Phones that are off for a day miss it.
   * `onProgress` runs after every group, so a long send can be followed.
   */
  async broadcast(
    tokens: string[],
    message: { title: string; body: string; data: Record<string, string> },
    onProgress: (sent: number, failed: number) => Promise<void>,
  ): Promise<void> {
    const unique = [...new Set(tokens)];
    let sent = 0;
    for (let i = 0; i < unique.length; i += EXPO_CHUNK_SIZE) {
      const group = unique.slice(i, i + EXPO_CHUNK_SIZE);
      const result = await this.deliverExpoPushMessages(
        group.map((to) => ({ to, ...message, sound: 'default', priority: 'high', channelId: 'fleet24-news', ttl: 86400 })),
        'admin message',
      );
      sent += result.sent;
      await onProgress(sent, i + group.length - sent);
    }
  }

  /**
   * Dispatches a push notification to a rider via Expo Push API.
   * Never throws or leaks handover OTPs.
   */
  async notifyRider(payload: RiderNotificationPayload): Promise<boolean> {
    this.logger.log(
      `[Notification] To Rider ${payload.riderId} | ${payload.type.toUpperCase()} | order=${payload.orderId}`,
    );

    const device = await this.getDeviceToken(payload.riderId);
    if (!device?.token) {
      this.logger.debug(
        `[Notification] No registered push device token for rider ${payload.riderId}. Skipping external push dispatch.`,
      );
      return true;
    }

    const safeData = sanitizeNotificationData({
      orderId: payload.orderId,
      deliveryId: payload.deliveryId,
      type: payload.type,
      ...payload.data,
    });

    return this.sendExpoPushMessages(
      [
        {
          to: device.token,
          title: payload.title,
          body: payload.body,
          sound: 'default',
          priority: 'high',
          channelId: 'fleet24-offers',
          data: safeData,
        },
      ],
      `rider=${payload.riderId} type=${payload.type}`,
    );
  }

  /**
   * Dispatches an order update push notification to a customer's registered device(s).
   * Never throws and never includes handover OTPs.
   */
  async notifyCustomer(payload: UserPushNotificationPayload): Promise<boolean> {
    if (!payload.userId) return true;
    const devices = await this.getUserDeviceTokens(payload.userId, 'customer');
    if (devices.length === 0) return true;

    const safeData = sanitizeNotificationData({
      orderId: payload.orderId,
      type: payload.type,
      role: 'customer',
      ...payload.data,
    });

    return this.sendExpoPushMessages(
      devices.map((device) => ({
        to: device.token,
        title: payload.title,
        body: payload.body,
        sound: 'default',
        priority: 'high',
        channelId: payload.channelId || 'fleet24-orders',
        data: safeData,
      })),
      `customer=${payload.userId} type=${payload.type}`,
    );
  }

  /**
   * Convenience helper when caller only holds orderId (e.g. delivery lifecycle hooks).
   */
  async notifyCustomerForOrder(payload: {
    orderId: string;
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
  }): Promise<boolean> {
    try {
      const [order] = await this.db
        .select({
          customerId: schema.orders.customerId,
          orderNumber: schema.orders.orderNumber,
        })
        .from(schema.orders)
        .where(eq(schema.orders.id, payload.orderId))
        .limit(1);

      if (!order?.customerId) return true;
      return this.notifyCustomer({
        userId: order.customerId,
        appRole: 'customer',
        orderId: payload.orderId,
        type: payload.type,
        title: payload.title,
        body: payload.body,
        data: {
          orderNumber: order.orderNumber,
          ...payload.data,
        },
      });
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Failed to resolve customer for order ${payload.orderId}: ${err?.message || err}`,
      );
      return false;
    }
  }

  /**
   * Convenience helper when caller only holds orderId and wants to alert the restaurant kitchen.
   */
  async notifyOutletForOrder(payload: {
    orderId: string;
    type: string;
    title: string;
    body: string;
    data?: Record<string, any>;
  }): Promise<boolean> {
    try {
      const [order] = await this.db
        .select({
          outletId: schema.orders.outletId,
          orderNumber: schema.orders.orderNumber,
        })
        .from(schema.orders)
        .where(eq(schema.orders.id, payload.orderId))
        .limit(1);

      if (!order?.outletId) return true;
      return this.notifyOutletStaff({
        outletId: order.outletId,
        orderId: payload.orderId,
        type: payload.type,
        title: payload.title,
        body: payload.body,
        data: {
          orderNumber: order.orderNumber,
          ...payload.data,
        },
      });
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Failed to resolve outlet for order ${payload.orderId}: ${err?.message || err}`,
      );
      return false;
    }
  }

  /**
   * Dispatches an order lifecycle push notification to all active staff and the owner of an outlet.
   * Never throws and never includes handover OTPs.
   */
  async notifyOutletStaff(payload: OutletPushNotificationPayload): Promise<boolean> {
    if (!payload.outletId) return true;

    try {
      const staffRows = await this.db
        .select({ userId: schema.restaurantStaff.userId })
        .from(schema.restaurantStaff)
        .where(
          and(
            eq(schema.restaurantStaff.outletId, payload.outletId),
            eq(schema.restaurantStaff.isActive, true),
          ),
        );

      const ownerRows = await this.db
        .select({ ownerId: schema.restaurants.ownerId })
        .from(schema.restaurantOutlets)
        .innerJoin(
          schema.restaurants,
          eq(schema.restaurantOutlets.restaurantId, schema.restaurants.id),
        )
        .where(
          and(
            eq(schema.restaurantOutlets.id, payload.outletId),
            eq(schema.restaurants.isActive, true),
          ),
        )
        .limit(1);

      const recipientUserIds = [
        ...staffRows.map((row) => row.userId),
        ...ownerRows.map((row) => row.ownerId).filter((id): id is string => Boolean(id)),
      ];

      const devices = await this.getUserDeviceTokens(recipientUserIds, 'restaurant_staff');
      if (devices.length === 0) return true;

      const safeData = sanitizeNotificationData({
        orderId: payload.orderId,
        outletId: payload.outletId,
        type: payload.type,
        role: 'restaurant_staff',
        ...payload.data,
      });

      return this.sendExpoPushMessages(
        devices.map((device) => ({
          to: device.token,
          title: payload.title,
          body: payload.body,
          sound: 'default',
          priority: 'high',
          channelId: 'fleet24-kitchen',
          data: safeData,
        })),
        `outlet=${payload.outletId} type=${payload.type}`,
      );
    } catch (err: any) {
      this.logger.warn(
        `[PushNotification] Failed to dispatch outlet staff push for ${payload.outletId}: ${err?.message || err}`,
      );
      return false;
    }
  }
}
