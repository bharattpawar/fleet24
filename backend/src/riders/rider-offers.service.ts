import {
  Optional,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
  ConflictException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, sql, desc } from 'drizzle-orm';
import { inArray } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { calculateRiderProximity } from '../common/utils/geo';
import { isUsableLocation } from '../users/address-location.util';
import { RidersService } from './riders.service';
import { RiderAssignmentService } from './rider-assignment.service';
import { NotificationService } from './notification.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { AdminFinanceService } from '../admin/admin-finance.service';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import {
  RejectDeliveryOfferDto,
  DeliveryOfferDetails,
} from './dto/delivery-offer.dto';
import {
  CustomerDeliveryTrackingResponse,
} from './dto/delivery-completion.dto';
import { ServiceZonesService } from '../service-zones/service-zones.service';

/** Numeric DB columns arrive as strings; returns null for missing or non-numeric values. */
function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

@Injectable()
export class RiderOffersService {
  private readonly logger = new Logger(RiderOffersService.name);

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly riderAssignmentService: RiderAssignmentService,
    private readonly notificationService: NotificationService,
    private readonly configService: ConfigService,
    private readonly trackingPublisher: TrackingPublisherService,
    private readonly ridersService: RidersService,
    private readonly financeService: AdminFinanceService,
    private readonly financialSettingsService: FinancialSettingsService,
    @Optional()
    private readonly serviceZones?: ServiceZonesService,
  ) {}

  /** The open pool and claiming are only for riders currently inside an active service zone. */
  private async assertRiderInsideServiceZone(riderId: string) {
    if (!this.serviceZones) return;
    const latest = await this.db.query.riderLocations.findFirst({
      where: eq(schema.riderLocations.riderId, riderId),
    });
    const { enforced, zone } = await this.serviceZones.locate(latest?.latitude, latest?.longitude);
    if (enforced && !zone) {
      throw new ForbiddenException(
        "You are outside Fleet24's service area. Move inside the delivery zone to see and claim orders.",
      );
    }
  }

  /**
   * Helper: Resolves the rider record for the authenticated user.
   */
  async getRiderForUser(userId: string) {
    const rider = await this.db.query.riders.findFirst({
      where: eq(schema.riders.userId, userId),
    });

    if (!rider) {
      throw new NotFoundException('Rider profile not found for authenticated user');
    }

    return rider;
  }

  /**
   * Outlet-to-customer trip distance for pay and display: the road distance measured at checkout,
   * else the straight line between the real points, else null (never a substituted value).
   */
  static tripDistanceMeters(
    order: { deliveryAddressSnapshot?: unknown; deliveryLatitude?: unknown; deliveryLongitude?: unknown },
    outlet: { latitude?: unknown; longitude?: unknown } | null | undefined,
  ): number | null {
    const road = Number((order.deliveryAddressSnapshot as any)?.roadDistanceMeters);
    if (Number.isFinite(road) && road > 0) return road;
    if (!outlet || !isUsableLocation(outlet.latitude, outlet.longitude)) return null;
    if (!isUsableLocation(order.deliveryLatitude, order.deliveryLongitude)) return null;
    return calculateRiderProximity(outlet.latitude as any, outlet.longitude as any, order.deliveryLatitude as any, order.deliveryLongitude as any)
      .distanceMeters;
  }

  /**
   * Throws unless the rider may see or take deliveries: verified by an admin and not suspended.
   * Self-registration grants the `rider` role while verification is still 'pending', so role
   * checks alone are not enough for any path that exposes orders or customer addresses.
   */
  static assertRiderCanTakeDeliveries(rider: { verificationStatus?: string | null; suspensionReason?: string | null }) {
    if (rider.verificationStatus !== 'approved') {
      throw new ForbiddenException(
        `Rider verification status is '${rider.verificationStatus}'. Only approved riders can take deliveries.`,
      );
    }
    if (rider.suspensionReason) {
      throw new ForbiddenException('Rider is currently suspended and cannot take deliveries.');
    }
  }

  /** Resolves the rider for the user and asserts they are approved and not suspended. */
  async getEligibleRiderForUser(userId: string) {
    const rider = await this.getRiderForUser(userId);
    RiderOffersService.assertRiderCanTakeDeliveries(rider);
    return rider;
  }

  /**
   * GET /api/v1/riders/orders/offers
   * Returns active, unexpired delivery offers belonging to the authenticated rider.
   */
  async getPendingOffers(userId: string): Promise<DeliveryOfferDetails[]> {
    const rider = await this.getRiderForUser(userId);
    const now = new Date();

    const pendingDeliveries = await this.db.query.deliveries.findMany({
      where: and(
        eq(schema.deliveries.riderId, rider.id),
        eq(schema.deliveries.status, 'assigned'),
        sql`${schema.deliveries.offerExpiresAt} > ${now}`,
      ),
      with: {
        order: {
          with: {
            outlet: true,
            items: true,
          },
        },
      },
      orderBy: [desc(schema.deliveries.assignedAt)],
    });

    // Resolve financial settings for estimated earnings calculation
    let activeSettings: any = null;
    try {
      activeSettings = await this.financialSettingsService.getActiveSettings();
    } catch {
      // non-critical fallback
    }

    return pendingDeliveries.map((d: any) => {
      const remainingSeconds = Math.max(
        0,
        Math.floor((new Date(d.offerExpiresAt!).getTime() - Date.now()) / 1000),
      );

      const addressSnapshot = d.order.deliveryAddressSnapshot as any;

      // Settings unreadable: the default settings, never a fixed amount.
      let estimatedEarnings: string | null = null;
      try {
        estimatedEarnings = this.financialSettingsService.calculateRiderEarning({
          settings: activeSettings?.settings ?? FinancialSettingsService.DEFAULT_SETTINGS,
          distanceMeters: d.distanceMeters ? Number(d.distanceMeters) : 0,
          orderPlacedAt: d.order.placedAt || undefined,
        }).finalEarning.toFixed(2);
      } catch {
        // Bad settings: show no amount rather than a made-up one
      }

      return {
        orderId: d.orderId,
        orderNumber: d.order.orderNumber,
        deliveryId: d.id,
        outletName: d.order.outlet.name,
        outletAddress: d.order.outlet.address,
        outletPhone: d.order.outlet.phone,
        outlet: {
          name: d.order.outlet.name,
          address: d.order.outlet.address,
          phone: d.order.outlet.phone,
          latitude: d.order.outlet.latitude != null ? Number(d.order.outlet.latitude) : undefined,
          longitude: d.order.outlet.longitude != null ? Number(d.order.outlet.longitude) : undefined,
        },
        distanceMeters: Number(d.distanceMeters || 0),
        distanceKm: Number(((Number(d.distanceMeters || 0)) / 1000).toFixed(2)),
        offerExpiresAt: d.offerExpiresAt!,
        remainingSeconds,
        secondsRemaining: remainingSeconds,
        estimatedEarnings,
        itemTotal: d.order.itemTotal,
        totalPayable: d.order.totalPayable,
        deliveryAddress: {
          label: addressSnapshot?.label,
          street: addressSnapshot?.addressLine1,
          addressLine1: addressSnapshot?.addressLine1,
          addressLine2: addressSnapshot?.addressLine2,
          city: addressSnapshot?.city,
          postalCode: addressSnapshot?.postalCode,
          landmark: addressSnapshot?.landmark,
          latitude: addressSnapshot?.latitude != null ? Number(addressSnapshot.latitude) : undefined,
          longitude: addressSnapshot?.longitude != null ? Number(addressSnapshot.longitude) : undefined,
        },
        items: (d.order.items || []).map((i: any) => ({
          name: i.itemName,
          quantity: i.quantity,
          unitPrice: i.unitPrice,
          totalPrice: i.totalPrice,
        })),
      };
    });
  }

  /**
   * GET /api/v1/riders/orders/available
   * Retrieves all orders waiting for rider assignment or ready for pickup.
   * Enables manual browsing and self-claiming for QA testing or open marketplace mode.
   */
  async getAvailableDeliveriesPool(userId: string) {
    const rider = await this.getEligibleRiderForUser(userId);
    await this.assertRiderInsideServiceZone(rider.id);

    // Fetch active non-delivered orders
    const claimableOrders = await this.db.query.orders.findMany({
      where: inArray(schema.orders.status, ['ready_for_pickup', 'confirmed', 'preparing']),
      with: {
        outlet: true,
        items: true,
      },
      orderBy: [desc(schema.orders.createdAt)],
      limit: 30,
    });

    if (claimableOrders.length === 0) {
      return [];
    }

    const orderIds = claimableOrders.map((o) => o.id);
    const existingDeliveries = await this.db.query.deliveries.findMany({
      where: inArray(schema.deliveries.orderId, orderIds),
    });

    const deliveryMap = new Map<string, any>();
    for (const d of existingDeliveries) {
      deliveryMap.set(d.orderId, d);
    }

    let activeSettings: any = null;
    try {
      activeSettings = await this.financialSettingsService.getActiveSettings();
    } catch {
      // non-critical
    }

    const availablePool = [];
    for (const o of claimableOrders) {
      const d = deliveryMap.get(o.id);

      // If delivery is already accepted by another rider, omit from available pool
      if (
        d &&
        d.riderId &&
        d.riderId !== rider.id &&
        ['accepted', 'at_restaurant', 'picked_up', 'arrived_customer', 'completed'].includes(d.status)
      ) {
        continue;
      }

      // Proximity & delivery distance
      const outletLat = o.outlet?.latitude != null ? Number(o.outlet.latitude) : undefined;
      const outletLon = o.outlet?.longitude != null ? Number(o.outlet.longitude) : undefined;
      const destLat = o.deliveryLatitude != null ? Number(o.deliveryLatitude) : undefined;
      const destLon = o.deliveryLongitude != null ? Number(o.deliveryLongitude) : undefined;
      const tripMeters = RiderOffersService.tripDistanceMeters(o, o.outlet);
      const distanceMeters = tripMeters ?? 0;
      const distanceKm = tripMeters === null ? null : Number((tripMeters / 1000).toFixed(1));

      // Unknown distance pays the configured minimum earning; no hard-coded amount.
      let estimatedEarnings: string | null = null;
      try {
        estimatedEarnings = this.financialSettingsService.calculateRiderEarning({
          settings: activeSettings?.settings ?? FinancialSettingsService.DEFAULT_SETTINGS,
          distanceMeters,
          orderPlacedAt: o.placedAt || undefined,
        }).finalEarning.toFixed(2);
      } catch {
        // Bad settings: show no amount rather than a made-up one
      }

      const address = o.deliveryAddressSnapshot as any;

      availablePool.push({
        orderId: o.id,
        orderNumber: o.orderNumber,
        orderStatus: o.status,
        deliveryId: d?.id || null,
        deliveryStatus: d?.status || 'unassigned',
        isClaimedByYou: d?.riderId === rider.id && ['accepted', 'at_restaurant', 'assigned'].includes(d?.status),
        totalPayable: o.totalPayable,
        itemTotal: o.itemTotal,
        placedAt: o.placedAt || o.createdAt,
        itemsCount: o.items?.length || 1,
        itemsSummary:
          o.items?.map((i: any) => `${i.quantity}x ${i.itemName}`).join(', ') || 'Food items',
        distanceMeters,
        distanceKm,
        estimatedEarnings,
        outlet: {
          id: o.outlet?.id,
          name: o.outlet?.name,
          address: o.outlet?.address,
          phone: o.outlet?.phone,
          latitude: outletLat,
          longitude: outletLon,
        },
        deliveryAddress: {
          addressLine1: address?.addressLine1 || address?.address || 'Customer Location',
          addressLine2: address?.addressLine2,
          city: address?.city,
          postalCode: address?.postalCode,
          landmark: address?.landmark,
          latitude: destLat,
          longitude: destLon,
        },
      });
    }

    return availablePool;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/claim
   * Instantly claims / accepts an available order from the database pool.
   * Assigns the delivery to the authenticated rider and transitions to active delivery.
   */
  async claimDelivery(userId: string, orderId: string) {
    const rider = await this.getEligibleRiderForUser(userId);
    await this.assertRiderInsideServiceZone(rider.id);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;
    let postCommitCustomerId: string | null = null;
    let postCommitOutletId: string | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      const now = new Date();

      // 1. Lock rider row FOR UPDATE
      const [riderRow] = await tx
        .select()
        .from(schema.riders)
        .where(eq(schema.riders.id, rider.id))
        .for('update');

      if (!riderRow) {
        throw new NotFoundException('Rider profile record not found');
      }
      // Re-check under the row lock: an admin may have suspended or rejected the rider meanwhile.
      RiderOffersService.assertRiderCanTakeDeliveries(riderRow);

      if (riderRow.currentActiveOrdersCount >= riderRow.maxActiveOrders) {
        throw new ConflictException(
          `Maximum capacity reached (${riderRow.maxActiveOrders} active orders). Complete your active delivery first.`,
        );
      }

      // 2. Lock order row FOR UPDATE
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');

      if (!order) {
        throw new NotFoundException(`Order ${orderId} not found`);
      }

      if (['delivered', 'cancelled', 'rejected'].includes(order.status)) {
        throw new BadRequestException(`Cannot claim order in terminal status '${order.status}'`);
      }

      // 3. Lock delivery row FOR UPDATE if exists
      const [existingDelivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      // Check if another rider already accepted
      if (
        existingDelivery &&
        existingDelivery.riderId &&
        existingDelivery.riderId !== rider.id &&
        ['accepted', 'at_restaurant', 'picked_up', 'arrived_customer'].includes(existingDelivery.status)
      ) {
        throw new ConflictException('This order has already been claimed by another rider');
      }

      // Calculate distance between outlet and destination
      const [outlet] = await tx
        .select()
        .from(schema.restaurantOutlets)
        .where(eq(schema.restaurantOutlets.id, order.outletId));

      // Real trip distance (road distance from checkout, else straight line); null when unknown.
      const tripMeters = RiderOffersService.tripDistanceMeters(order, outlet);
      const distanceMeters = tripMeters === null ? null : String(tripMeters);

      let deliveryRecord: any;
      if (existingDelivery) {
        const [updated] = await tx
          .update(schema.deliveries)
          .set({
            riderId: rider.id,
            status: 'accepted',
            assignedAt: existingDelivery.assignedAt || now,
            distanceMeters,
            offerExpiresAt: null,
            dispatchFailureReason: null,
            updatedAt: now,
          })
          .where(eq(schema.deliveries.id, existingDelivery.id))
          .returning();
        deliveryRecord = updated;
      } else {
        const [inserted] = await tx
          .insert(schema.deliveries)
          .values({
            orderId: order.id,
            riderId: rider.id,
            status: 'accepted',
            assignedAt: now,
            distanceMeters,
            offerExpiresAt: null,
            dispatchFailureReason: null,
          })
          .returning();
        deliveryRecord = inserted;
      }

      // 4. Increment active orders counter for rider
      const newActiveCount = riderRow.currentActiveOrdersCount + 1;
      const shouldMarkBusy = newActiveCount >= riderRow.maxActiveOrders;

      await tx
        .update(schema.riders)
        .set({
          currentActiveOrdersCount: newActiveCount,
          availabilityStatus: shouldMarkBusy ? 'busy' : 'available',
          updatedAt: now,
        })
        .where(eq(schema.riders.id, rider.id));

      // 5. Update or insert attempt record to 'accepted'
      await tx
        .insert(schema.deliveryAssignmentAttempts)
        .values({
          deliveryId: deliveryRecord.id,
          orderId: order.id,
          riderId: rider.id,
          status: 'accepted',
          offeredAt: now,
          respondedAt: now,
        });

      postCommitStatusPayload = {
        orderId: order.id,
        deliveryId: deliveryRecord.id,
        status: 'accepted',
        orderStatus: order.status,
        updatedAt: now.toISOString(),
        message: 'Rider claimed the delivery order',
      };
      postCommitCustomerId = order.customerId;
      postCommitOutletId = order.outletId;

      this.logger.log(
        `Rider ${rider.id} claimed order ${order.orderNumber} successfully. Delivery ID: ${deliveryRecord.id}`,
      );

      return {
        orderId: order.id,
        orderNumber: order.orderNumber,
        deliveryId: deliveryRecord.id,
        status: 'accepted',
        acceptedAt: now,
        message: 'Order claimed successfully',
      };
    });

    if (postCommitStatusPayload) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommitStatusPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast claim event: ${wsErr?.message || wsErr}`);
      }
    }

    if (postCommitCustomerId && this.notificationService?.notifyCustomer) {
      this.notificationService
        .notifyCustomer({
          userId: postCommitCustomerId,
          appRole: 'customer',
          orderId: txResult.orderId,
          type: 'rider_assigned',
          title: 'Delivery Partner Assigned',
          body: `A delivery partner is on the way to the restaurant for order ${txResult.orderNumber}.`,
          data: { orderNumber: txResult.orderNumber, deliveryId: txResult.deliveryId },
        })
        .catch(() => {});
    }

    if (postCommitOutletId && this.notificationService?.notifyOutletStaff) {
      this.notificationService
        .notifyOutletStaff({
          outletId: postCommitOutletId,
          orderId: txResult.orderId,
          type: 'rider_assigned',
          title: 'Rider Assigned',
          body: `A delivery partner accepted order ${txResult.orderNumber} for pickup.`,
          data: { orderNumber: txResult.orderNumber, deliveryId: txResult.deliveryId },
        })
        .catch(() => {});
    }

    return txResult;
  }

  /**
   * GET /api/v1/riders/orders/active
   * Retrieves currently active in-flight deliveries belonging to the authenticated rider.
   * State: 'accepted', 'at_restaurant', 'picked_up', 'arrived_customer'
   * Does NOT expose customer plaintext delivery OTP.
   */
  async getActiveDeliveriesForRider(userId: string) {
    const rider = await this.getRiderForUser(userId);

    const activeStatuses: (
      | 'accepted'
      | 'at_restaurant'
      | 'picked_up'
      | 'arrived_customer'
    )[] = ['accepted', 'at_restaurant', 'picked_up', 'arrived_customer'];

    const activeDeliveries = await this.db.query.deliveries.findMany({
      where: and(
        eq(schema.deliveries.riderId, rider.id),
        inArray(schema.deliveries.status, activeStatuses),
      ),
      with: {
        order: {
          with: {
            outlet: true,
          },
        },
      },
      orderBy: [desc(schema.deliveries.updatedAt)],
    });

    return activeDeliveries.map((d) => {
      const addressSnapshot = d.order.deliveryAddressSnapshot as any;

      const storedMeters = d.distanceMeters != null ? Number(d.distanceMeters) : null;
      const effectiveMeters =
        storedMeters !== null && Number.isFinite(storedMeters) ? storedMeters : RiderOffersService.tripDistanceMeters(d.order, d.order.outlet);
      const effectiveKm = effectiveMeters === null ? null : Number((effectiveMeters / 1000).toFixed(1));

      const outletLat = Number(d.order.outlet.latitude);
      const outletLon = Number(d.order.outlet.longitude);
      const destLat = Number(d.order.deliveryLatitude);
      const destLon = Number(d.order.deliveryLongitude);

      return {
        deliveryId: d.id,
        orderId: d.orderId,
        orderNumber: d.order.orderNumber,
        deliveryStatus: d.status,
        status: d.status,
        orderStatus: d.order.status,
        distanceMeters: effectiveMeters,
        distanceKm: effectiveKm,
        restaurant: {
          id: d.order.outlet.id,
          name: d.order.outlet.name,
          phone: d.order.outlet.phone,
          address: d.order.outlet.address,
          latitude: outletLat,
          longitude: outletLon,
        },
        deliveryAddress: {
          label: addressSnapshot?.label,
          addressLine1: addressSnapshot?.addressLine1 || addressSnapshot?.address,
          addressLine2: addressSnapshot?.addressLine2,
          city: addressSnapshot?.city,
          postalCode: addressSnapshot?.postalCode,
          landmark: addressSnapshot?.landmark,
          latitude: destLat,
          longitude: destLon,
        },
        customerInstructions: d.order.customerInstructions,
        timestamps: {
          assignedAt: d.assignedAt,
          pickedUpAt: d.pickedUpAt,
          arrivedCustomerAt: d.arrivedCustomerAt,
        },
      };
    });
  }

  /**
   * POST /api/v1/riders/orders/:orderId/accept
   * Accept an assigned delivery offer.
   * Atomically locks delivery and rider, checks unexpired status, converts pending offer to active delivery.
   */
  async acceptOffer(userId: string, orderId: string) {
    const rider = await this.getEligibleRiderForUser(userId);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      const now = new Date();

      // 1. Lock delivery row FOR UPDATE
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) {
        throw new NotFoundException(`No delivery found for order ${orderId}`);
      }

      // Idempotency: If already accepted by this rider, return cleanly
      if (delivery.riderId === rider.id && delivery.status === 'accepted') {
        return {
          orderId,
          deliveryId: delivery.id,
          status: 'accepted',
          message: 'Delivery offer is already accepted',
        };
      }

      // Verify ownership
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('This delivery offer does not belong to you');
      }

      // Verify pending status
      if (delivery.status !== 'assigned') {
        throw new BadRequestException(
          `Cannot accept delivery in status '${delivery.status}'. Offer is no longer pending.`,
        );
      }

      // Verify expiry
      if (delivery.offerExpiresAt && delivery.offerExpiresAt <= now) {
        throw new BadRequestException('Delivery offer has expired and can no longer be accepted');
      }

      // 2. Lock rider row FOR UPDATE to safely maintain capacity counters
      const [riderRow] = await tx
        .select()
        .from(schema.riders)
        .where(eq(schema.riders.id, rider.id))
        .for('update');

      if (!riderRow) {
        throw new NotFoundException('Rider profile record not found');
      }
      // Re-check under the row lock: an admin may have suspended or rejected the rider meanwhile.
      RiderOffersService.assertRiderCanTakeDeliveries(riderRow);

      if (riderRow.currentActiveOrdersCount >= riderRow.maxActiveOrders) {
        throw new ConflictException('Rider maximum active orders capacity reached');
      }

      // 3. Increment currentActiveOrdersCount by 1
      const newActiveCount = riderRow.currentActiveOrdersCount + 1;
      const shouldMarkBusy = newActiveCount >= riderRow.maxActiveOrders;

      await tx
        .update(schema.riders)
        .set({
          currentActiveOrdersCount: newActiveCount,
          availabilityStatus: shouldMarkBusy ? 'busy' : riderRow.availabilityStatus,
          updatedAt: now,
        })
        .where(eq(schema.riders.id, rider.id));

      // 4. Update delivery status to 'accepted'
      const [updatedDelivery] = await tx
        .update(schema.deliveries)
        .set({
          status: 'accepted',
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id))
        .returning();

      // 5. Update latest assignment attempt entry to 'accepted'
      await tx
        .update(schema.deliveryAssignmentAttempts)
        .set({
          status: 'accepted',
          respondedAt: now,
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.deliveryAssignmentAttempts.deliveryId, delivery.id),
            eq(schema.deliveryAssignmentAttempts.riderId, rider.id),
            eq(schema.deliveryAssignmentAttempts.status, 'offered'),
          ),
        );

      this.logger.log(
        `Rider ${rider.id} accepted delivery offer for order ${orderId}. Active orders: ${newActiveCount}/${riderRow.maxActiveOrders}`,
      );

      postCommitStatusPayload = {
        orderId,
        deliveryId: updatedDelivery.id,
        status: 'accepted',
        orderStatus: 'confirmed',
        updatedAt: now.toISOString(),
        message: 'Rider accepted the delivery offer',
      };

      return {
        orderId,
        deliveryId: updatedDelivery.id,
        status: updatedDelivery.status,
        acceptedAt: now,
        message: 'Delivery offer accepted successfully',
      };
    });

    if (postCommitStatusPayload) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommitStatusPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast accepted event: ${wsErr?.message || wsErr}`);
      }
    }

    this.notificationService
      ?.notifyCustomerForOrder?.({
        orderId: txResult.orderId,
        type: 'rider_assigned',
        title: 'Delivery Partner Assigned',
        body: 'A delivery partner has accepted your order and is heading to the restaurant.',
        data: { deliveryId: txResult.deliveryId },
      })
      ?.catch(() => {});

    this.notificationService
      ?.notifyOutletForOrder?.({
        orderId: txResult.orderId,
        type: 'rider_assigned',
        title: 'Rider Assigned',
        body: 'A delivery partner has accepted this order and is heading for pickup.',
        data: { deliveryId: txResult.deliveryId },
      })
      ?.catch(() => {});

    return txResult;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/reject
   * Reject an assigned delivery offer.
   * Releases capacity reservation and automatically triggers reassignment to another rider.
   */
  async rejectOffer(userId: string, orderId: string, dto: RejectDeliveryOfferDto) {
    const rider = await this.getRiderForUser(userId);

    const reassignmentInfo = await this.db.transaction(async (tx) => {
      const now = new Date();

      // 1. Lock delivery row
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) {
        throw new NotFoundException(`No delivery found for order ${orderId}`);
      }

      // Verify ownership
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('This delivery offer does not belong to you');
      }

      // Verify status: must be 'assigned'
      if (delivery.status !== 'assigned') {
        throw new BadRequestException(
          `Cannot reject delivery in status '${delivery.status}'. Offer is not pending.`,
        );
      }

      // 2. Mark latest assignment attempt as 'rejected'
      await tx
        .update(schema.deliveryAssignmentAttempts)
        .set({
          status: 'rejected',
          respondedAt: now,
          rejectionReason: dto.reason || 'Declined by rider',
          updatedAt: now,
        })
        .where(
          and(
            eq(schema.deliveryAssignmentAttempts.deliveryId, delivery.id),
            eq(schema.deliveryAssignmentAttempts.riderId, rider.id),
            eq(schema.deliveryAssignmentAttempts.status, 'offered'),
          ),
        );

      // 3. Reset delivery to 'unassigned' and clear rider
      await tx
        .update(schema.deliveries)
        .set({
          status: 'unassigned',
          riderId: null,
          offerExpiresAt: null,
          lastDispatchAttemptAt: now,
          dispatchFailureReason: `Previous rider declined: ${dto.reason || 'No reason specified'}`,
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id));

      this.logger.log(`Rider ${rider.id} rejected delivery offer for order ${orderId}`);

      return { orderId };
    });

    // 4. Trigger assignment to another eligible rider outside the transaction
    this.riderAssignmentService
      .assignOrder(reassignmentInfo.orderId)
      .catch((err) => {
        this.logger.error(
          `Automatic reassignment after rider rejection failed for order ${orderId}: ${err?.message || err}`,
        );
      });

    return {
      orderId,
      status: 'rejected',
      message: 'Delivery offer rejected. Reassignment initiated.',
    };
  }

  /**
   * Centralized Delivery Cancellation Cleanup Operation.
   * Atomically cancels the delivery, releases rider capacity where appropriate,
   * expires pending attempts, and invalidates OTPs.
   *
   * Case A: Offer assigned but not accepted -> mark cancelled, expire attempts, do not decrement active count.
   * Case B: Rider accepted/at restaurant but not picked up -> mark cancelled, decrement active count, restore availability.
   * Case C: Rider picked up food (out_for_delivery / arrived_customer) -> rejects auto-cancellation, requires operational resolution.
   */
  async cleanupDeliveryForCancelledOrder(
    orderId: string,
    cancelledByUserId: string | null,
    reason: string,
    tx: any,
  ): Promise<{ deliveryId?: string; previousStatus?: string; releasedRiderId?: string }> {
    const now = new Date();

    // 1. Lock delivery row FOR UPDATE
    const [delivery] = await tx
      .select()
      .from(schema.deliveries)
      .where(eq(schema.deliveries.orderId, orderId))
      .for('update');

    if (!delivery) {
      return {};
    }

    // Terminal states cannot be cleaned up
    if (delivery.status === 'completed' || delivery.status === 'cancelled') {
      return { deliveryId: delivery.id, previousStatus: delivery.status };
    }

    // Case C: Rider already picked up the food
    if (
      delivery.status === 'picked_up' ||
      delivery.status === 'arrived_customer'
    ) {
      throw new BadRequestException(
        `Cannot automatically cancel order ${orderId}. Food has already been picked up by the delivery rider and is in transit. Contact admin operations.`,
      );
    }

    let releasedRiderId: string | undefined = undefined;

    // Case B: Rider accepted or is at the restaurant (has committed capacity)
    if (delivery.status === 'accepted' || delivery.status === 'at_restaurant') {
      if (delivery.riderId) {
        const [riderRow] = await tx
          .select()
          .from(schema.riders)
          .where(eq(schema.riders.id, delivery.riderId))
          .for('update');

        if (riderRow) {
          const newActiveCount = Math.max(0, riderRow.currentActiveOrdersCount - 1);
          let newAvailability = riderRow.availabilityStatus;
          if (
            riderRow.verificationStatus === 'approved' &&
            !riderRow.suspensionReason &&
            riderRow.isOnline &&
            newActiveCount < riderRow.maxActiveOrders
          ) {
            newAvailability = 'available';
          }

          await tx
            .update(schema.riders)
            .set({
              currentActiveOrdersCount: newActiveCount,
              availabilityStatus: newAvailability,
              updatedAt: now,
            })
            .where(eq(schema.riders.id, riderRow.id));

          releasedRiderId = riderRow.id;
        }
      }
    }

    // Expire any outstanding offered attempts
    await tx
      .update(schema.deliveryAssignmentAttempts)
      .set({
        status: 'expired',
        respondedAt: now,
        rejectionReason: `Order cancelled: ${reason}`,
        updatedAt: now,
      })
      .where(
        and(
          eq(schema.deliveryAssignmentAttempts.deliveryId, delivery.id),
          eq(schema.deliveryAssignmentAttempts.status, 'offered'),
        ),
      );

    // Invalidate delivery and wipe OTPs
    await tx
      .update(schema.deliveries)
      .set({
        status: 'cancelled',
        offerExpiresAt: null,
        deliveryOtpHash: null,
        encryptedDeliveryOtp: null,
        dispatchFailureReason: `Cancelled: ${reason}`,
        updatedAt: now,
      })
      .where(eq(schema.deliveries.id, delivery.id));

    this.logger.log(
      `Delivery ${delivery.id} for order ${orderId} cancelled (previous status: ${delivery.status}, released rider: ${releasedRiderId || 'none'})`,
    );

    return {
      deliveryId: delivery.id,
      previousStatus: delivery.status,
      releasedRiderId,
    };
  }

  /**
   * POST /api/v1/riders/orders/:orderId/arrived
   * Confirm rider arrival at restaurant (accepted -> at_restaurant)
   */
  async confirmArrival(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      if (delivery.status !== 'accepted') {
        throw new BadRequestException(
          `Cannot mark arrived at restaurant from status '${delivery.status}'. Must be 'accepted'.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.deliveries)
        .set({
          status: 'at_restaurant',
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id))
        .returning();

      postCommitStatusPayload = {
        orderId,
        deliveryId: updated.id,
        status: 'at_restaurant',
        orderStatus: 'preparing',
        updatedAt: now.toISOString(),
        message: 'Rider arrived at restaurant',
      };

      return {
        orderId,
        deliveryId: updated.id,
        status: updated.status,
        message: 'Rider arrival at restaurant confirmed',
      };
    });

    if (postCommitStatusPayload) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommitStatusPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast at_restaurant event: ${wsErr?.message || wsErr}`);
      }
    }

    return txResult;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/pickup
   * Confirm order pickup from kitchen (at_restaurant -> picked_up)
   */
  async confirmPickup(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      if (delivery.status !== 'at_restaurant') {
        throw new BadRequestException(
          `Cannot mark picked up from status '${delivery.status}'. Must be 'at_restaurant'.`,
        );
      }

      const now = new Date();

      const [updated] = await tx
        .update(schema.deliveries)
        .set({
          status: 'picked_up',
          pickedUpAt: now,
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id))
        .returning();

      // Advance order status to 'out_for_delivery'
      await tx
        .update(schema.orders)
        .set({
          status: 'out_for_delivery',
          updatedAt: now,
        })
        .where(eq(schema.orders.id, orderId));

      // Order status history audit
      await tx.insert(schema.orderStatusHistory).values({
        orderId,
        previousStatus: 'ready_for_pickup',
        newStatus: 'out_for_delivery',
        changedByUserId: userId,
        reason: 'Picked up by delivery rider',
      });

      postCommitStatusPayload = {
        orderId,
        deliveryId: updated.id,
        status: 'picked_up',
        orderStatus: 'out_for_delivery',
        updatedAt: now.toISOString(),
        message: 'Order picked up and is out for delivery',
      };

      return {
        orderId,
        deliveryId: updated.id,
        status: updated.status,
        pickedUpAt: now,
        message: 'Order picked up successfully. Status is now out_for_delivery.',
      };
    });

    if (postCommitStatusPayload) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommitStatusPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast picked_up event: ${wsErr?.message || wsErr}`);
      }
    }

    this.notificationService
      ?.notifyCustomerForOrder?.({
        orderId: txResult.orderId,
        type: 'order_picked_up',
        title: 'Order On The Way',
        body: 'Your order has been picked up and is out for delivery.',
        data: { deliveryId: txResult.deliveryId },
      })
      ?.catch(() => {});

    return txResult;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/arrived-customer
   * Confirm rider arrival at customer doorstep (picked_up -> arrived_customer)
   */
  async confirmArrivedCustomer(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      // Idempotent if already in arrived_customer
      if (delivery.status === 'arrived_customer') {
        return {
          orderId,
          deliveryId: delivery.id,
          status: 'arrived_customer',
          message: 'Rider arrival at customer doorstep already confirmed',
        };
      }

      if (delivery.status !== 'picked_up') {
        throw new BadRequestException(
          `Cannot mark arrived at customer from status '${delivery.status}'. Must be 'picked_up'.`,
        );
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.deliveries)
        .set({
          status: 'arrived_customer',
          arrivedCustomerAt: now,
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id))
        .returning();

      postCommitStatusPayload = {
        orderId,
        deliveryId: updated.id,
        status: 'arrived_customer',
        orderStatus: 'out_for_delivery',
        updatedAt: now.toISOString(),
        message: 'Rider arrived at customer doorstep',
      };

      return {
        orderId,
        deliveryId: updated.id,
        status: updated.status,
        arrivedCustomerAt: now,
        message: 'Rider arrival at customer confirmed',
      };
    });

    if (postCommitStatusPayload) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommitStatusPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast arrived_customer event: ${wsErr?.message || wsErr}`);
      }

      this.notificationService
        ?.notifyCustomerForOrder?.({
          orderId: txResult.orderId,
          type: 'rider_arrived',
          title: 'Rider Arrived',
          body: 'Your delivery partner has arrived at your doorstep.',
          data: { deliveryId: txResult.deliveryId },
        })
        ?.catch(() => {});
    }

    return txResult;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/complete
   * Rider marks the order delivered after reaching the customer (arrived_customer -> completed).
   * Riders are Fleet24 staff, so no customer code is needed; the audit trail records that the rider closed it.
   */
  async completeDelivery(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);
    const postCommit: {
      completedEvent?: Parameters<TrackingPublisherService['publishDeliveryCompleted']>[0];
      riderStatusEvent?: {
        riderId: string;
        payload: Parameters<TrackingPublisherService['publishStatusUpdatedToRider']>[1];
      };
      riderPush?: Parameters<NotificationService['notifyRider']>[0];
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string };
    } = {};

    const txResult = await this.db.transaction(async (tx) => {
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      if (delivery.status === 'completed') return this.alreadyCompletedResult(orderId, delivery.id);

      if (delivery.status !== 'arrived_customer') {
        throw new BadRequestException(
          `Cannot complete delivery from status '${delivery.status}'. Rider must confirm arrival at customer doorstep first.`,
        );
      }

      return this.finalizeDelivery(tx, delivery, userId, 'Marked delivered by rider', postCommit);
    });

    this.dispatchFinalizePostCommit(postCommit);
    return txResult;
  }

  /**
   * POST /api/v1/orders/:orderId/delivery/confirm
   * Customer taps "I got my order" (picked_up | arrived_customer -> completed).
   */
  async confirmDeliveryByCustomer(customerId: string, orderId: string) {
    const postCommit: {
      completedEvent?: Parameters<TrackingPublisherService['publishDeliveryCompleted']>[0];
      riderStatusEvent?: {
        riderId: string;
        payload: Parameters<TrackingPublisherService['publishStatusUpdatedToRider']>[1];
      };
      riderPush?: Parameters<NotificationService['notifyRider']>[0];
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string };
    } = {};

    const txResult = await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select({ id: schema.orders.id, customerId: schema.orders.customerId })
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId));

      if (!order || order.customerId !== customerId) {
        throw new NotFoundException(`Order '${orderId}' not found.`);
      }

      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!delivery) throw new BadRequestException('This order has no delivery yet.');

      if (delivery.status === 'completed') return this.alreadyCompletedResult(orderId, delivery.id);

      if (delivery.status !== 'picked_up' && delivery.status !== 'arrived_customer') {
        throw new BadRequestException('You can confirm delivery once the rider has picked up your order.');
      }

      return this.finalizeDelivery(
        tx,
        delivery,
        customerId,
        'Customer confirmed they received the order',
        postCommit,
      );
    });

    this.dispatchFinalizePostCommit(postCommit);
    return txResult;
  }

  private dispatchFinalizePostCommit(postCommit: {
    completedEvent?: Parameters<TrackingPublisherService['publishDeliveryCompleted']>[0];
    riderStatusEvent?: {
      riderId: string;
      payload: Parameters<TrackingPublisherService['publishStatusUpdatedToRider']>[1];
    };
    riderPush?: Parameters<NotificationService['notifyRider']>[0];
    customerPush?: { orderId: string; deliveryId: string; orderNumber?: string };
  }) {
    if (postCommit.completedEvent) {
      try {
        this.trackingPublisher.publishDeliveryCompleted(postCommit.completedEvent);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast completed event: ${wsErr?.message || wsErr}`);
      }
    }

    if (postCommit.riderStatusEvent) {
      try {
        this.trackingPublisher.publishStatusUpdatedToRider(
          postCommit.riderStatusEvent.riderId,
          postCommit.riderStatusEvent.payload,
        );
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast completed rider event: ${wsErr?.message || wsErr}`);
      }
    }

    if (postCommit.riderPush && this.notificationService?.notifyRider) {
      this.notificationService.notifyRider(postCommit.riderPush).catch(() => {});
    }

    if (postCommit.customerPush && this.notificationService?.notifyCustomerForOrder) {
      this.notificationService
        .notifyCustomerForOrder({
          orderId: postCommit.customerPush.orderId,
          type: 'order_delivered',
          title: 'Order Delivered',
          body: postCommit.customerPush.orderNumber
            ? `Order ${postCommit.customerPush.orderNumber} has been delivered. Enjoy your meal!`
            : 'Your order has been delivered. Enjoy your meal!',
          data: { deliveryId: postCommit.customerPush.deliveryId },
        })
        .catch(() => {});
    }
  }

  private alreadyCompletedResult(orderId: string, deliveryId: string) {
    return {
      orderId,
      deliveryId,
      status: 'completed',
      message: 'Delivery is already completed',
      alreadyCompleted: true,
    };
  }

  /**
   * Completes a locked delivery: releases rider capacity exactly once, advances the order to delivered,
   * writes the audit row, books rider earning and restaurant credit, and broadcasts completion.
   * Must run inside the caller's transaction with the delivery row already locked FOR UPDATE.
   */
  private async finalizeDelivery(
    tx: any,
    delivery: typeof schema.deliveries.$inferSelect,
    actorUserId: string,
    reason: string,
    postCommit?: {
      completedEvent?: Parameters<TrackingPublisherService['publishDeliveryCompleted']>[0];
      riderStatusEvent?: {
        riderId: string;
        payload: Parameters<TrackingPublisherService['publishStatusUpdatedToRider']>[1];
      };
      riderPush?: Parameters<NotificationService['notifyRider']>[0];
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string };
    },
  ) {
    const now = new Date();
    const orderId = delivery.orderId;
    const riderId = delivery.riderId;
    if (!riderId) throw new BadRequestException('This delivery has no rider assigned.');

    // Lock rider row FOR UPDATE to safely release capacity
    const [riderRow] = await tx
      .select()
      .from(schema.riders)
      .where(eq(schema.riders.id, riderId))
      .for('update');

    if (riderRow) {
      const newActiveCount = Math.max(0, riderRow.currentActiveOrdersCount - 1);
      // Restore availability to 'available' if rider is approved, not suspended, and was online/busy
      let newAvailability = riderRow.availabilityStatus;
      if (
        riderRow.verificationStatus === 'approved' &&
        !riderRow.suspensionReason &&
        riderRow.isOnline &&
        newActiveCount < riderRow.maxActiveOrders
      ) {
        newAvailability = 'available';
      }

      await tx
        .update(schema.riders)
        .set({
          currentActiveOrdersCount: newActiveCount,
          availabilityStatus: newAvailability,
          updatedAt: now,
        })
        .where(eq(schema.riders.id, riderId));
    }

    // Update delivery status to 'completed'
    const [updatedDelivery] = await tx
      .update(schema.deliveries)
      .set({
        status: 'completed',
        deliveredAt: now,
        arrivedCustomerAt: delivery.arrivedCustomerAt ?? now,
        updatedAt: now,
      })
      .where(eq(schema.deliveries.id, delivery.id))
      .returning();

    // Update order status to 'delivered'
    await tx
      .update(schema.orders)
      .set({
        status: 'delivered',
        deliveredAt: now,
        updatedAt: now,
      })
      .where(eq(schema.orders.id, orderId));

    // Order status history audit (reason records who closed it: customer or rider)
    await tx.insert(schema.orderStatusHistory).values({
      orderId,
      previousStatus: 'out_for_delivery',
      newStatus: 'delivered',
      changedByUserId: actorUserId,
      reason,
    });

    this.logger.log(`Order ${orderId} delivered by rider ${riderId} (${reason})`);

    // Atomic Financial Ledger Operations (Dynamic Rider Earning & Restaurant Delivery Credits)
    // Executed within the outer tx: any ledger failure aborts delivery completion to guarantee financial consistency.
    const [order] = await tx
      .select({
        orderNumber: schema.orders.orderNumber,
        outletId: schema.orders.outletId,
      })
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId));

    // Restaurant Monthly Credit Block Consumption
    if (order?.outletId) {
      const [outlet] = await tx
        .select({ restaurantId: schema.restaurantOutlets.restaurantId })
        .from(schema.restaurantOutlets)
        .where(eq(schema.restaurantOutlets.id, order.outletId));

      if (outlet?.restaurantId) {
        await this.financialSettingsService.consumeRestaurantDeliveryCredit(
          outlet.restaurantId,
          orderId,
          tx,
        );
      }
    }

    // Dynamic Rider Earning Credit (Using configured strategy, slabs, distance, and IST peak hours)
    await this.financeService.recordDeliveryEarning(
      orderId,
      riderId,
      updatedDelivery.id,
      undefined, // uses persisted delivery.distanceMeters
      tx,
    );

    if (postCommit) {
      postCommit.completedEvent = {
        orderId,
        deliveryId: updatedDelivery.id,
        completedAt: now.toISOString(),
        message: 'Order delivered successfully',
      };
      postCommit.riderStatusEvent = {
        riderId,
        payload: {
          orderId,
          deliveryId: updatedDelivery.id,
          status: 'completed',
          orderStatus: 'delivered',
          updatedAt: now.toISOString(),
          message: reason,
        },
      };
      if (actorUserId !== riderRow?.userId) {
        postCommit.riderPush = {
          riderId,
          orderId,
          deliveryId: updatedDelivery.id,
          type: 'delivery_completed',
          title: 'Delivery completed',
          body: 'The customer confirmed they received the order.',
        };
      } else {
        postCommit.customerPush = {
          orderId,
          deliveryId: updatedDelivery.id,
          orderNumber: order?.orderNumber,
        };
      }
    }

    return {
      orderId,
      deliveryId: updatedDelivery.id,
      status: 'completed',
      deliveredAt: now,
      message: 'Order delivery completed successfully',
    };
  }

  /**
   * Helper for customer order tracking:
   * Returns current delivery status and rider public info for order owner,
   * and whether the customer can confirm receipt.
   */
  async getDeliveryForCustomer(
    customerId: string,
    orderId: string,
  ): Promise<CustomerDeliveryTrackingResponse> {
    const order = await this.db.query.orders.findFirst({
      where: and(
        eq(schema.orders.id, orderId),
        eq(schema.orders.customerId, customerId),
      ),
      with: {
        outlet: true,
      },
    });

    if (!order) {
      throw new NotFoundException(`Order '${orderId}' not found.`);
    }

    const delivery = await this.db.query.deliveries.findFirst({
      where: eq(schema.deliveries.orderId, orderId),
      with: {
        rider: true,
      },
    });

    // The customer can tap "I got my order" once the rider has picked it up.
    const canConfirmDelivery =
      !!delivery && (delivery.status === 'picked_up' || delivery.status === 'arrived_customer');

    // Fetch latest rider location if delivery is in an active tracking state
    let riderLocation: {
      latitude: number;
      longitude: number;
      accuracy?: number | null;
      heading?: number | null;
      speed?: number | null;
      capturedAt?: Date | null;
      updatedAt: Date;
      freshness: string;
      ageSeconds: number;
    } | null = null;

    const trackableStatuses = ['assigned', 'accepted', 'at_restaurant', 'picked_up', 'arrived_customer'];
    if (delivery?.riderId && trackableStatuses.includes(delivery.status)) {
      const location = await this.db.query.riderLocations.findFirst({
        where: eq(schema.riderLocations.riderId, delivery.riderId),
      });

      if (location) {
        const { freshness, ageSeconds } = this.ridersService.calculateLocationFreshness(
          location.updatedAt,
        );
        riderLocation = {
          latitude: Number(location.latitude),
          longitude: Number(location.longitude),
          accuracy: location.accuracy !== null ? Number(location.accuracy) : null,
          heading: location.heading !== null ? Number(location.heading) : null,
          speed: location.speed !== null ? Number(location.speed) : null,
          capturedAt: location.capturedAt,
          updatedAt: location.updatedAt,
          freshness,
          ageSeconds,
        };
      }
    }

    return {
      orderId: order.id,
      orderNumber: order.orderNumber,
      orderStatus: order.status,
      deliveryStatus: delivery?.status || 'unassigned',
      canConfirmDelivery,
      restaurant: {
        name: order.outlet.name,
        address: order.outlet.address,
        phone: order.outlet.phone,
        latitude: toFiniteNumber(order.outlet.latitude),
        longitude: toFiniteNumber(order.outlet.longitude),
      },
      rider: delivery?.rider
        ? {
            fullName: delivery.rider.fullName,
            vehicleType: delivery.rider.vehicleType,
            vehicleNumber: delivery.rider.vehicleNumber,
            location: riderLocation,
          }
        : null,
      timestamps: {
        placedAt: order.placedAt,
        confirmedAt: order.confirmedAt,
        assignedAt: delivery?.assignedAt || null,
        pickedUpAt: delivery?.pickedUpAt || null,
        arrivedCustomerAt: delivery?.arrivedCustomerAt || null,
        deliveredAt: delivery?.deliveredAt || order.deliveredAt,
      },
      deliveryAddress: order.deliveryAddressSnapshot,
    };
  }
}

