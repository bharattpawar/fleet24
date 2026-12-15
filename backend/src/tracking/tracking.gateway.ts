import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayConnection,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Inject, Injectable, Logger, OnModuleDestroy, forwardRef } from '@nestjs/common';
import { Server, Socket } from 'socket.io';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, gt } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { AuthenticatedUserPayload } from '../auth/decorators/auth.decorators';
import {
  DELIVERY_WS_EVENTS,
  SubscribeDeliveryPayload,
  SubscribeOutletPayload,
  DeliveryLocationPayload,
  DeliveryRiderAssignedPayload,
  DeliveryStatusUpdatedPayload,
  DeliveryAssignedToRiderPayload,
  DeliveryCompletedPayload,
  DeliveryCancelledPayload,
  OrderCreatedPayload,
} from './tracking.constants';
import { RidersService } from '../riders/riders.service';
import { isAllowedOrigin, parseCorsOrigins } from '../config/cors-origins';

export interface AuthenticatedSocket extends Socket {
  user?: AuthenticatedUserPayload;
  /** Settles once the handshake token has been checked; message handlers wait for it. */
  authReady?: Promise<void>;
}

@Injectable()
@WebSocketGateway({
  namespace: '/tracking',
})
export class TrackingGateway implements OnGatewayConnection, OnGatewayDisconnect, OnModuleDestroy {
  private readonly logger = new Logger(TrackingGateway.name);

  @WebSocketServer()
  server!: Server;

  /**
   * Tracks active throttled broadcasts per delivery { deliveryId: { lastBroadcastAt, lastLat, lastLng } }
   */
  private readonly broadcastThrottles = new Map<
    string,
    { lastBroadcastAt: number; lastLat: number; lastLng: number }
  >();

  /**
   * Minimum interval in milliseconds between location broadcasts to the same delivery room (e.g. 2000ms = 2s)
   */
  public static readonly MIN_BROADCAST_INTERVAL_MS = 2000;

  /**
   * Minimum movement in meters to trigger a broadcast if interval has not elapsed (e.g. 5 meters)
   */
  public static readonly MIN_MOVEMENT_METERS = 5;

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    @Inject(forwardRef(() => RidersService))
    private readonly ridersService: RidersService,
  ) {}

  /**
   * Room name convention for an order's delivery tracking
   */
  static getDeliveryRoom(orderId: string): string {
    return `delivery:${orderId}`;
  }

  disconnectUser(userId: string) {
    this.server?.in(`user:${userId}`).disconnectSockets(true);
  }

  /**
   * Room name convention for a rider's private dispatch & offer channel
   */
  static getRiderRoom(riderId: string): string {
    return `rider:${riderId}`;
  }

  /**
   * Room name convention for a restaurant outlet's live kitchen order channel
   */
  static getOutletRoom(outletId: string): string {
    return `outlet:${outletId}`;
  }

  private getOriginPolicy(): { allowedOrigins: string[]; isDevelopment: boolean } {
    const rawCors = this.configService.get<string>('CORS_ORIGINS');
    const isDevelopment = this.configService.get<string>('NODE_ENV') === 'development';
    let allowedOrigins: string[] = [];
    if (rawCors && /^https?:\/\//i.test(rawCors.trim())) {
      try {
        allowedOrigins = parseCorsOrigins(rawCors);
      } catch {
        allowedOrigins = [];
      }
    }
    return { allowedOrigins, isDevelopment };
  }

  /**
   * Authenticate socket during initial handshake.
   * Token can be supplied in socket.handshake.auth.token or Authorization header.
   */
  handleConnection(client: AuthenticatedSocket): Promise<void> {
    // Stored synchronously: a client may emit subscribe as soon as it connects, before the
    // session lookup below has finished.
    client.authReady = this.authenticate(client);
    return client.authReady;
  }

  private async authenticate(client: AuthenticatedSocket): Promise<void> {
    try {
      const originHeader =
        typeof client.handshake.headers?.origin === 'string'
          ? client.handshake.headers.origin
          : undefined;
      const { allowedOrigins, isDevelopment } = this.getOriginPolicy();
      if (!isAllowedOrigin(originHeader, allowedOrigins, isDevelopment)) {
        this.logger.warn(
          `[TrackingGateway] Connection rejected: Origin '${originHeader}' not allowed (socket: ${client.id})`,
        );
        client.emit(DELIVERY_WS_EVENTS.ERROR, {
          code: 'ORIGIN_NOT_ALLOWED',
          message: 'Origin is not allowed by WebSocket CORS policy',
        });
        client.disconnect(true);
        return;
      }

      const rawToken =
        client.handshake.auth?.token ||
        client.handshake.headers?.authorization ||
        client.handshake.query?.token;

      const token = typeof rawToken === 'string' ? rawToken.replace(/^Bearer\s+/i, '').trim() : null;

      if (!token) {
        this.logger.warn(`[TrackingGateway] Connection rejected: Missing authentication token (socket: ${client.id})`);
        client.emit(DELIVERY_WS_EVENTS.ERROR, {
          code: 'UNAUTHENTICATED',
          message: 'Authentication token is required to establish connection',
        });
        client.disconnect(true);
        return;
      }

      const secret = this.configService.get<string>('JWT_ACCESS_SECRET');
      const payload = await this.jwtService.verifyAsync<AuthenticatedUserPayload>(token, {
        secret,
      });

      if (!payload || !payload.userId || !payload.sessionId || !Array.isArray(payload.roles)) {
        this.logger.warn(`[TrackingGateway] Connection rejected: Malformed JWT payload (socket: ${client.id})`);
        client.emit(DELIVERY_WS_EVENTS.ERROR, {
          code: 'INVALID_TOKEN',
          message: 'Token payload missing required identifiers',
        });
        client.disconnect(true);
        return;
      }

      await client.join?.(`user:${payload.userId}`);
      const session = await this.db.query.userSessions.findFirst({
        where: and(eq(schema.userSessions.id, payload.sessionId), eq(schema.userSessions.userId, payload.userId),
          eq(schema.userSessions.isRevoked, false), gt(schema.userSessions.expiresAt, new Date())),
      });
      const user = session && await this.db.query.users.findFirst({
        where: and(eq(schema.users.id, payload.userId), eq(schema.users.isActive, true)),
      });
      if (!session || !user) throw new Error('Session ended or account is closed.');

      // Attach verified user payload to the socket instance
      client.user = payload;

      // If user has 'rider' role, auto-join their private rider dispatch room
      if (payload.roles.includes('rider')) {
        const rider = await this.db.query.riders.findFirst({
          where: eq(schema.riders.userId, payload.userId),
        });
        if (rider) {
          const riderRoom = TrackingGateway.getRiderRoom(rider.id);
          await client.join(riderRoom);
          this.logger.log(`[TrackingGateway] Rider socket ${client.id} joined private room ${riderRoom}`);
        }
      }

      // If user has 'restaurant_staff' role, auto-join all their assigned active outlet kitchen rooms
      if (payload.roles.includes('restaurant_staff')) {
        const assignments = await this.db.query.restaurantStaff.findMany({
          where: and(
            eq(schema.restaurantStaff.userId, payload.userId),
            eq(schema.restaurantStaff.isActive, true),
          ),
          columns: { outletId: true },
        });

        for (const assignment of assignments) {
          const outletRoom = TrackingGateway.getOutletRoom(assignment.outletId);
          await client.join(outletRoom);
          this.logger.log(
            `[TrackingGateway] Restaurant staff socket ${client.id} auto-joined outlet room ${outletRoom}`,
          );
        }
      }

      this.logger.log(
        `[TrackingGateway] Socket connected: ${client.id} (user: ${payload.userId}, roles: ${payload.roles.join(',')})`,
      );
    } catch (err: any) {
      this.logger.warn(`[TrackingGateway] Connection rejected: ${err.message} (socket: ${client.id})`);
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'AUTHENTICATION_FAILED',
        message: 'Invalid or expired authentication token',
      });
      client.disconnect(true);
    }
  }

  handleDisconnect(client: AuthenticatedSocket) {
    if (client.user) {
      this.logger.log(`[TrackingGateway] Socket disconnected: ${client.id} (user: ${client.user.userId})`);
    }
  }

  /**
   * Subscribe customer to real-time updates for their active order.
   * Enforces strict authorization and eligibility checks.
   */
  @SubscribeMessage(DELIVERY_WS_EVENTS.SUBSCRIBE)
  async handleSubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: SubscribeDeliveryPayload,
  ) {
    await client.authReady;
    if (!client.user) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'UNAUTHENTICATED',
        message: 'Must authenticate before subscribing to delivery tracking',
      });
      return;
    }

    const { orderId } = data || {};
    if (!orderId || typeof orderId !== 'string') {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'INVALID_ORDER_ID',
        message: 'Valid orderId is required to subscribe',
      });
      return;
    }

    // Role check: Only customers (order owners) can join tracking rooms
    if (!client.user.roles.includes('customer')) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'FORBIDDEN_ROLE',
        message: 'Only customers may subscribe to live order tracking',
        orderId,
      });
      return;
    }

    // Database verification: Verify order ownership and active delivery state
    const order = await this.db.query.orders.findFirst({
      where: and(
        eq(schema.orders.id, orderId),
        eq(schema.orders.customerId, client.user.userId),
      ),
    });

    if (!order) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'ORDER_NOT_FOUND',
        message: 'Order not found or does not belong to you',
        orderId,
      });
      return;
    }

    // Retrieve associated delivery record
    const delivery = await this.db.query.deliveries.findFirst({
      where: eq(schema.deliveries.orderId, orderId),
    });

    if (!delivery) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'DELIVERY_UNASSIGNED',
        message: 'No delivery assignment exists for this order yet',
        orderId,
      });
      return;
    }

    // Check eligible tracking states:
    // assigned, accepted, at_restaurant, picked_up, arrived_customer
    const eligibleStatuses = ['assigned', 'accepted', 'at_restaurant', 'picked_up', 'arrived_customer'];
    if (!eligibleStatuses.includes(delivery.status)) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'DELIVERY_NOT_TRACKABLE',
        message: `Delivery in status '${delivery.status}' is not eligible for live tracking`,
        orderId,
      });
      return;
    }

    // Join room
    const room = TrackingGateway.getDeliveryRoom(orderId);
    await client.join(room);

    this.logger.log(
      `[TrackingGateway] User ${client.user.userId} joined room ${room} (delivery: ${delivery.id}, status: ${delivery.status})`,
    );

    client.emit(DELIVERY_WS_EVENTS.SUBSCRIBED, {
      orderId,
      deliveryId: delivery.id,
      deliveryStatus: delivery.status,
      room,
    });
  }

  /**
   * Unsubscribe from order tracking
   */
  @SubscribeMessage(DELIVERY_WS_EVENTS.UNSUBSCRIBE)
  async handleUnsubscribe(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: SubscribeDeliveryPayload,
  ) {
    const { orderId } = data || {};
    if (orderId) {
      const room = TrackingGateway.getDeliveryRoom(orderId);
      await client.leave(room);
      client.emit(DELIVERY_WS_EVENTS.UNSUBSCRIBED, { orderId, room });
    }
  }

  // ================= RESTAURANT OUTLET SUBSCRIPTIONS =================

  /**
   * Explicitly subscribe to a restaurant outlet kitchen channel.
   * Enforces that the caller is an active staff member assigned to that outlet, or an admin.
   */
  @SubscribeMessage(DELIVERY_WS_EVENTS.SUBSCRIBE_OUTLET)
  async handleSubscribeOutlet(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: SubscribeOutletPayload,
  ) {
    await client.authReady;
    if (!client.user) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'UNAUTHENTICATED',
        message: 'Must authenticate before subscribing to outlet order feed',
      });
      return;
    }

    const { outletId } = data || {};
    if (!outletId || typeof outletId !== 'string') {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'INVALID_OUTLET_ID',
        message: 'Valid outletId is required to subscribe',
      });
      return;
    }

    // Verify outlet exists
    const outlet = await this.db.query.restaurantOutlets.findFirst({
      where: eq(schema.restaurantOutlets.id, outletId),
      columns: { id: true, name: true, isActive: true },
    });

    if (!outlet) {
      client.emit(DELIVERY_WS_EVENTS.ERROR, {
        code: 'OUTLET_NOT_FOUND',
        message: `Outlet with ID '${outletId}' not found`,
        outletId,
      });
      return;
    }

    // Authorization check: Admins bypass outlet assignment; staff must have active record
    const isAdmin = client.user.roles.includes('admin');
    if (!isAdmin) {
      const staffRecord = await this.db.query.restaurantStaff.findFirst({
        where: and(
          eq(schema.restaurantStaff.userId, client.user.userId),
          eq(schema.restaurantStaff.outletId, outletId),
          eq(schema.restaurantStaff.isActive, true),
        ),
      });

      if (!staffRecord) {
        this.logger.warn(
          `[TrackingGateway] User ${client.user.userId} rejected from subscribing to outlet ${outletId}: Insufficient permissions`,
        );
        client.emit(DELIVERY_WS_EVENTS.ERROR, {
          code: 'UNAUTHORIZED_OUTLET_ACCESS',
          message: `Access denied. You are not assigned as active staff to outlet '${outletId}'`,
          outletId,
        });
        return;
      }
    }

    const room = TrackingGateway.getOutletRoom(outletId);
    await client.join(room);

    this.logger.log(
      `[TrackingGateway] User ${client.user.userId} joined outlet room ${room} (${outlet.name})`,
    );

    client.emit(DELIVERY_WS_EVENTS.OUTLET_SUBSCRIBED, {
      outletId,
      room,
      outletName: outlet.name,
    });
  }

  /**
   * Unsubscribe from restaurant outlet kitchen channel
   */
  @SubscribeMessage(DELIVERY_WS_EVENTS.UNSUBSCRIBE_OUTLET)
  async handleUnsubscribeOutlet(
    @ConnectedSocket() client: AuthenticatedSocket,
    @MessageBody() data: SubscribeOutletPayload,
  ) {
    const { outletId } = data || {};
    if (outletId) {
      const room = TrackingGateway.getOutletRoom(outletId);
      await client.leave(room);
      client.emit(DELIVERY_WS_EVENTS.OUTLET_UNSUBSCRIBED, { outletId, room });
    }
  }

  // ================= BROADCASTING HELPERS =================

  /**
   * Broadcasts rider GPS location update to the active delivery room with throttling & freshness protection.
   */
  broadcastLocationUpdate(payload: DeliveryLocationPayload): boolean {
    if (!this.server) {
      return false;
    }

    const { orderId, deliveryId, latitude, longitude } = payload;
    const now = Date.now();

    // Throttling logic per deliveryId
    const throttle = this.broadcastThrottles.get(deliveryId);
    if (throttle) {
      const elapsed = now - throttle.lastBroadcastAt;
      const isMoved =
        Math.abs(throttle.lastLat - latitude) > 0.00005 ||
        Math.abs(throttle.lastLng - longitude) > 0.00005;

      // Suppress if too frequent and no significant movement
      if (elapsed < TrackingGateway.MIN_BROADCAST_INTERVAL_MS && !isMoved) {
        return false;
      }
    }

    // Update throttle record
    this.broadcastThrottles.set(deliveryId, {
      lastBroadcastAt: now,
      lastLat: latitude,
      lastLng: longitude,
    });

    const room = TrackingGateway.getDeliveryRoom(orderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.LOCATION_UPDATED, payload);
    return true;
  }

  /**
   * Broadcasts rider assignment to the delivery room.
   */
  broadcastRiderAssigned(payload: DeliveryRiderAssignedPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getDeliveryRoom(payload.orderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.RIDER_ASSIGNED, payload);
  }

  /**
   * Broadcasts delivery status update (e.g. accepted, at_restaurant, picked_up, arrived_customer).
   */
  broadcastStatusUpdated(payload: DeliveryStatusUpdatedPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getDeliveryRoom(payload.orderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.STATUS_UPDATED, payload);
  }

  /**
   * Sends a delivery status update to the assigned rider's private room (rider sockets do not join delivery rooms).
   */
  broadcastStatusUpdatedToRider(riderId: string, payload: DeliveryStatusUpdatedPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getRiderRoom(riderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.STATUS_UPDATED, payload);
  }

  /**
   * Tells a rider, in their private room, that a delivery was assigned to them directly.
   */
  broadcastDeliveryAssigned(riderId: string, payload: DeliveryAssignedToRiderPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getRiderRoom(riderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.DELIVERY_ASSIGNED, payload);
  }

  /**
   * Broadcasts delivery completed and kicks sockets out of the tracking room.
   */
  broadcastCompleted(payload: DeliveryCompletedPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getDeliveryRoom(payload.orderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.COMPLETED, payload);

    // Clean up throttling state
    this.broadcastThrottles.delete(payload.deliveryId);

    // Evict all sockets from this completed room to prevent stale eavesdropping
    this.server.in(room).socketsLeave(room);
  }

  /**
   * Broadcasts delivery cancellation and closes the tracking room.
   */
  broadcastCancelled(payload: DeliveryCancelledPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getDeliveryRoom(payload.orderId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.CANCELLED, payload);

    if (payload.deliveryId) {
      this.broadcastThrottles.delete(payload.deliveryId);
    }

    this.server.in(room).socketsLeave(room);
  }

  /**
   * Broadcasts a newly placed order to the restaurant outlet's kitchen room.
   * Triggered immediately and strictly after successful payment verification.
   */
  broadcastOrderCreated(outletId: string, payload: OrderCreatedPayload) {
    if (!this.server) return;
    const room = TrackingGateway.getOutletRoom(outletId);
    this.server.to(room).emit(DELIVERY_WS_EVENTS.ORDER_CREATED, payload);
    this.logger.log(
      `[TrackingGateway] Broadcasted ${DELIVERY_WS_EVENTS.ORDER_CREATED} for order ${payload.orderNumber} to room ${room}`,
    );
  }

  async onModuleDestroy(): Promise<void> {
    this.broadcastThrottles.clear();
    if (this.server && typeof this.server.close === 'function') {
      this.logger.log('[TrackingGateway] Closing Socket.IO /tracking server...');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 3000);
        this.server.close(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}
