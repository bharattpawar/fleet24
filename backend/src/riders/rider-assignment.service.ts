import {
  Optional,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, sql, inArray, asc } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { isDispatchRelaxed } from './dispatch-config';
import { calculateRiderProximity, DEFAULT_RIDER_PICKUP_RADIUS_METERS } from '../common/utils/geo';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { NotificationService } from './notification.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { ServiceZonesService } from '../service-zones/service-zones.service';

export interface CandidateRider {
  riderId: string;
  userId: string;
  fullName: string | null;
  latitude: number;
  longitude: number;
  distanceMeters: number;
  distanceKm: number;
  currentActiveOrdersCount: number;
  maxActiveOrders: number;
  effectiveCapacity: number;
}

export interface AssignmentResult {
  assigned: boolean;
  orderId: string;
  orderNumber: string;
  deliveryId?: string;
  riderId?: string;
  distanceMeters?: number;
  status: string;
  message?: string;
  candidatesCount: number;
}

export interface ReleaseDeliveryParams {
  orderId: string;
  /** Why the delivery is being taken from the rider (stored on the attempt and the delivery). */
  reason: string;
  /** When set, only this rider's own delivery may be released (the rider-initiated path). */
  riderId?: string;
  /** Search for another rider straight away. Defaults to true. */
  reassign?: boolean;
}

export interface ReleaseDeliveryResult {
  orderId: string;
  released: boolean;
  releasedRiderId?: string;
  message: string;
}

import { hasBoughtGroceries, pickupPoint } from './grocery-progress';

const SUPERSEDED_OFFER_REASON = 'Superseded by direct assignment';

@Injectable()
export class RiderAssignmentService {
  private readonly logger = new Logger(RiderAssignmentService.name);

  /** Orders the restaurant has accepted and not yet handed over: the only ones a rider can be assigned. */
  public static readonly DISPATCHABLE_ORDER_STATUSES: readonly string[] = ['confirmed', 'preparing', 'ready_for_pickup'];

  /** Delivery states in which a rider already holds the delivery (capacity already reserved). */
  public static readonly ASSIGNED_DELIVERY_STATUSES: readonly string[] = [
    'accepted',
    'at_restaurant',
    'picked_up',
    'arrived_customer',
    'completed',
  ];

  /** Nearest candidates whose rows are locked and re-checked in one assignment. */
  public static readonly MAX_CANDIDATES_TO_TRY = 5;

  /**
   * An assigned rider whose last location is older than this (server receive time, not the phone's
   * clock) before pickup is treated as unreachable and the delivery is reassigned.
   */
  public static readonly UNRESPONSIVE_RIDER_SECONDS = 600;

  /** Do not judge a rider's silence until this long after the assignment. */
  public static readonly ASSIGNMENT_GRACE_SECONDS = 120;

  /**
   * Stale GPS threshold: 300 seconds (5 minutes)
   */
  public static readonly MAX_LOCATION_AGE_SECONDS = 300;

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly notificationService: NotificationService,
    private readonly trackingPublisher: TrackingPublisherService,
    @Optional()
    private readonly serviceZones?: ServiceZonesService,
    @Optional()
    private readonly financialSettingsService?: FinancialSettingsService,
  ) {}

  /** Admin-set rider search radius around the restaurant (Delivery Serviceability settings). */
  async getRiderPickupRadiusMeters(): Promise<number> {
    try {
      const active = await this.financialSettingsService?.getActiveSettings();
      const value = Number(active?.settings?.deliveryServiceability?.riderPickupRadiusMeters);
      if (Number.isFinite(value) && value > 0) return value;
    } catch {
      // fall back to the default below
    }
    return DEFAULT_RIDER_PICKUP_RADIUS_METERS;
  }

  /**
   * Evaluates location freshness:
   * In production: strictly MAX_LOCATION_AGE_SECONDS (300s).
   * Relaxed only by the explicit local flag (see dispatch-config.ts).
   */
  isLocationFresh(
    updatedAt: Date | null | undefined,
    capturedAt: Date | null | undefined,
    maxAgeSeconds: number = RiderAssignmentService.MAX_LOCATION_AGE_SECONDS,
  ): boolean {
    if (isDispatchRelaxed()) return true;

    if (!updatedAt) return false;

    const now = Date.now();
    const serverAgeSeconds = Math.max(0, Math.floor((now - new Date(updatedAt).getTime()) / 1000));
    if (serverAgeSeconds > maxAgeSeconds) {
      return false;
    }

    if (capturedAt) {
      const gpsAgeSeconds = Math.max(0, Math.floor((now - new Date(capturedAt).getTime()) / 1000));
      if (gpsAgeSeconds > maxAgeSeconds) {
        return false;
      }
    }

    return true;
  }

  /**
   * Finds the best eligible rider candidate for a restaurant outlet within 3 KM.
   * Ranking:
   * 1. Shortest distance (ascending)
   * 2. Lower active delivery count (ascending)
   * 3. Deterministic tie-breaker (riderId ascending)
   */
  async findBestCandidateRider(
    outletLat: number,
    outletLon: number,
    orderIdOrTx?: string | any,
    maybeTx?: any,
  ): Promise<{ bestCandidate: CandidateRider | null; candidatesCount: number; rankedCandidates: CandidateRider[] }> {
    const orderId = typeof orderIdOrTx === 'string' ? orderIdOrTx : undefined;
    const tx = typeof orderIdOrTx === 'object' && orderIdOrTx !== null ? orderIdOrTx : maybeTx;
    const dbClient = tx || this.db;

    const isDev = isDispatchRelaxed();
    const pickupRadiusMeters = await this.getRiderPickupRadiusMeters();
    // Geographic bounding box pre-filter sized from the admin radius (+15% margin; relaxed in dev)
    const radiusDegLat = (pickupRadiusMeters / 111_320) * 1.15;
    const radiusDegLon = radiusDegLat / Math.max(Math.cos((outletLat * Math.PI) / 180), 0.2);
    const latDelta = isDev ? 50.0 : radiusDegLat;
    const lonDelta = isDev ? 50.0 : radiusDegLon;
    const minLat = outletLat - latDelta;
    const maxLat = outletLat + latDelta;
    const minLon = outletLon - lonDelta;
    const maxLon = outletLon + lonDelta;

    const now = new Date();

    // Never offer this order again to a rider it was taken from (released, declined or timed out),
    // in any environment: otherwise the worker would hand it straight back. A leftover offer that
    // direct assignment merely withdrew does not count against its rider.
    const excludedRiderIds: string[] = [];
    if (orderId) {
      const pastAttempts = await dbClient
        .select({ riderId: schema.deliveryAssignmentAttempts.riderId })
        .from(schema.deliveryAssignmentAttempts)
        .where(
          and(
            eq(schema.deliveryAssignmentAttempts.orderId, orderId),
            sql`${schema.deliveryAssignmentAttempts.status} IN ('rejected', 'expired')`,
            sql`coalesce(${schema.deliveryAssignmentAttempts.rejectionReason}, '') <> ${SUPERSEDED_OFFER_REASON}`,
          ),
        );
      for (const a of pastAttempts) {
        if (a.riderId) excludedRiderIds.push(a.riderId);
      }
    }

    // Query active available riders with their latest locations
    // Excludes offline, unapproved, suspended riders
    const rawRiders = await dbClient
      .select({
        riderId: schema.riders.id,
        userId: schema.riders.userId,
        fullName: schema.riders.fullName,
        verificationStatus: schema.riders.verificationStatus,
        availabilityStatus: schema.riders.availabilityStatus,
        suspensionReason: schema.riders.suspensionReason,
        currentActiveOrdersCount: schema.riders.currentActiveOrdersCount,
        maxActiveOrders: schema.riders.maxActiveOrders,
        latitude: schema.riderLocations.latitude,
        longitude: schema.riderLocations.longitude,
        capturedAt: schema.riderLocations.capturedAt,
        updatedAt: schema.riderLocations.updatedAt,
      })
      .from(schema.riders)
      .innerJoin(
        schema.riderLocations,
        eq(schema.riders.id, schema.riderLocations.riderId),
      )
      .where(
        and(
          eq(schema.riders.verificationStatus, 'approved'),
          eq(schema.riders.availabilityStatus, 'available'),
          sql`${schema.riders.suspensionReason} IS NULL`,
          sql`${schema.riderLocations.latitude}::numeric >= ${minLat} AND ${schema.riderLocations.latitude}::numeric <= ${maxLat}`,
          sql`${schema.riderLocations.longitude}::numeric >= ${minLon} AND ${schema.riderLocations.longitude}::numeric <= ${maxLon}`,
          excludedRiderIds.length > 0
            ? sql`${schema.riders.id} NOT IN ${excludedRiderIds}`
            : sql`TRUE`,
        ),
      );

    if (!rawRiders || rawRiders.length === 0) {
      return { bestCandidate: null, candidatesCount: 0, rankedCandidates: [] };
    }

    // Check active pending offers to calculate real capacity reservations
    // A pending offer that has not expired reserves 1 slot of delivery capacity
    const riderIds = rawRiders.map((r: any) => r.riderId);
    const activeOffers = await dbClient
      .select({
        riderId: schema.deliveries.riderId,
        count: sql<number>`count(*)::int`,
      })
      .from(schema.deliveries)
      .where(
        and(
          sql`${schema.deliveries.riderId} IN ${riderIds}`,
          eq(schema.deliveries.status, 'assigned'),
          sql`(${schema.deliveries.offerExpiresAt} IS NULL OR ${schema.deliveries.offerExpiresAt} > ${now})`,
        ),
      )
      .groupBy(schema.deliveries.riderId);

    const pendingOfferMap = new Map<string, number>();
    for (const offer of activeOffers) {
      if (offer.riderId) {
        pendingOfferMap.set(offer.riderId, offer.count);
      }
    }

    const eligibleCandidates: CandidateRider[] = [];

    for (const r of rawRiders) {
      // 1. Freshness check (In dev mode, relaxed to 24h for smooth local testing)
      const maxAgeSec = isDev ? 86400 : RiderAssignmentService.MAX_LOCATION_AGE_SECONDS;
      if (!this.isLocationFresh(r.updatedAt, r.capturedAt, maxAgeSec)) {
        continue;
      }

      // 2. Capacity check (active orders count + pending offer reservations < maxActiveOrders)
      const pendingOffersCount = pendingOfferMap.get(r.riderId) || 0;
      const totalCommitted = r.currentActiveOrdersCount + pendingOffersCount;
      if (totalCommitted >= r.maxActiveOrders) {
        continue;
      }

      // 3. Exact Haversine proximity check (within the admin rider search radius in prod; relaxed in dev)
      const proximity = calculateRiderProximity(
        r.latitude,
        r.longitude,
        outletLat,
        outletLon,
        pickupRadiusMeters,
      );

      if (!isDev && !proximity.isWithinRadius) {
        continue;
      }

      // 4. Riders outside every active service zone get no offers.
      if (this.serviceZones && !(await this.serviceZones.isServiceable(r.latitude, r.longitude))) {
        continue;
      }

      eligibleCandidates.push({
        riderId: r.riderId,
        userId: r.userId,
        fullName: r.fullName,
        latitude: Number(r.latitude),
        longitude: Number(r.longitude),
        distanceMeters: proximity.distanceMeters,
        distanceKm: proximity.distanceKm,
        currentActiveOrdersCount: r.currentActiveOrdersCount,
        maxActiveOrders: r.maxActiveOrders,
        effectiveCapacity: r.maxActiveOrders - totalCommitted,
      });
    }

    if (eligibleCandidates.length === 0) {
      return { bestCandidate: null, candidatesCount: 0, rankedCandidates: [] };
    }

    // 4. Rank candidates:
    // Priority 1: Shortest distance
    // Priority 2: Lower active delivery count
    // Priority 3: Deterministic tie-breaker on riderId
    eligibleCandidates.sort((a, b) => {
      if (Math.abs(a.distanceMeters - b.distanceMeters) > 1e-4) {
        return a.distanceMeters - b.distanceMeters;
      }
      if (a.currentActiveOrdersCount !== b.currentActiveOrdersCount) {
        return a.currentActiveOrdersCount - b.currentActiveOrdersCount;
      }
      return a.riderId.localeCompare(b.riderId);
    });

    return {
      bestCandidate: eligibleCandidates[0],
      candidatesCount: eligibleCandidates.length,
      rankedCandidates: eligibleCandidates,
    };
  }

  /**
   * Direct assignment: gives an accepted order to the nearest eligible rider, with no offer and no
   * acceptance step. The rider is responsible for the delivery the moment this commits.
   *
   * Everything that matters happens in ONE transaction, in this lock order (the same order every
   * other flow that touches these rows uses: orders -> deliveries -> riders):
   *   1. lock the order, then its delivery row;
   *   2. if a rider already holds the delivery, return it unchanged (a repeated or concurrent
   *      dispatch can therefore never assign twice or count capacity twice);
   *   3. rank candidates, then lock the nearest few rider rows in id order (deterministic, so two
   *      dispatches can never deadlock on each other's riders) and re-check eligibility and
   *      capacity UNDER the lock, because the ranking read was unlocked;
   *   4. reserve one capacity slot on the chosen rider and write the assignment together.
   * Push and socket events go out only after the commit.
   *
   * With no eligible rider the delivery stays `unassigned` with the reason; the worker retries.
   */
  async assignOrder(orderId: string): Promise<AssignmentResult> {
    this.logger.log(`Attempting automatic rider assignment for order ${orderId}`);

    const postCommit: {
      riderPush?: Parameters<NotificationService['notifyRider']>[0];
      riderAssigned?: {
        riderId: string;
        payload: Parameters<TrackingPublisherService['publishDeliveryAssigned']>[1];
      };
      statusUpdated?: Parameters<TrackingPublisherService['publishStatusUpdated']>[0];
      riderAssignedPayload?: Parameters<TrackingPublisherService['publishRiderAssigned']>[0];
      notifyParties?: { orderId: string; deliveryId: string; isGrocery: boolean };
    } = {};

    const assignmentResult = await this.db.transaction(async (tx) => {
      // 1. Row-level lock on the order, then on its delivery (lock order: orders -> deliveries -> riders)
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');

      if (!order) {
        throw new NotFoundException(`Order with ID ${orderId} not found`);
      }

      // 2. Eligibility checks for order dispatch
      if (order.status === 'pending_payment') {
        throw new BadRequestException(`Cannot assign rider to unpaid order in status '${order.status}'`);
      }
      if (order.status === 'cancelled' || order.status === 'rejected') {
        throw new BadRequestException(
          `Cannot assign rider to order in terminal status '${order.status}'`,
        );
      }
      if (order.status === 'delivered') {
        throw new BadRequestException(`Order ${order.orderNumber} is already delivered`);
      }

      const existingDeliveries = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      const existingDelivery = existingDeliveries[0] || null;

      // Idempotency: a rider already holds this delivery. Nothing is written, nothing is counted.
      if (
        existingDelivery &&
        existingDelivery.riderId &&
        RiderAssignmentService.ASSIGNED_DELIVERY_STATUSES.includes(existingDelivery.status)
      ) {
        this.logger.log(
          `Order ${order.orderNumber} already has an active delivery assignment (${existingDelivery.status}, rider: ${existingDelivery.riderId})`,
        );
        return {
          assigned: true,
          orderId: order.id,
          orderNumber: order.orderNumber,
          deliveryId: existingDelivery.id,
          riderId: existingDelivery.riderId,
          distanceMeters: existingDelivery.distanceMeters ? Number(existingDelivery.distanceMeters) : undefined,
          status: existingDelivery.status,
          message: 'Order already has an active assignment',
          candidatesCount: 1,
        };
      }

      // Only an order the restaurant has accepted can be dispatched.
      if (!RiderAssignmentService.DISPATCHABLE_ORDER_STATUSES.includes(order.status)) {
        throw new BadRequestException(
          `Order ${order.orderNumber} has not been accepted by the restaurant (status '${order.status}'), so no rider can be assigned yet`,
        );
      }

      // A timed offer left over from before direct assignment is withdrawn; it never reserved capacity.
      if (existingDelivery?.status === 'assigned') {
        await tx
          .update(schema.deliveryAssignmentAttempts)
          .set({
            status: 'expired',
            respondedAt: new Date(),
            rejectionReason: SUPERSEDED_OFFER_REASON,
            updatedAt: new Date(),
          })
          .where(
            and(
              eq(schema.deliveryAssignmentAttempts.deliveryId, existingDelivery.id),
              eq(schema.deliveryAssignmentAttempts.status, 'offered'),
            ),
          );
      }

      // 3. Retrieve restaurant outlet coordinates
      const [outlet] = await tx
        .select({
          id: schema.restaurantOutlets.id,
          latitude: schema.restaurantOutlets.latitude,
          longitude: schema.restaurantOutlets.longitude,
          name: schema.restaurantOutlets.name,
          address: schema.restaurantOutlets.address,
          phone: schema.restaurantOutlets.phone,
        })
        .from(schema.restaurantOutlets)
        .where(eq(schema.restaurantOutlets.id, order.outletId));

      if (!outlet || !outlet.latitude || !outlet.longitude) {
        throw new BadRequestException(
          `Restaurant outlet for order ${order.orderNumber} has missing GPS coordinates`,
        );
      }

      const outletLat = Number(outlet.latitude);
      const outletLon = Number(outlet.longitude);

      // 4. Rank eligible riders (unlocked read), nearest to where they have to go first
      const isGrocery = order.vertical === 'grocery';
      const pickup = pickupPoint(order, outlet);
      const { rankedCandidates } = await this.findBestCandidateRider(pickup.latitude, pickup.longitude, orderId, tx);
      const shortlist = rankedCandidates.slice(0, RiderAssignmentService.MAX_CANDIDATES_TO_TRY);

      const now = new Date();

      // 5. Lock the shortlisted riders in id order and re-check them under the lock
      let chosen: CandidateRider | null = null;
      let chosenRow: any = null;
      if (shortlist.length > 0) {
        const lockedRows = await tx
          .select()
          .from(schema.riders)
          .where(inArray(schema.riders.id, shortlist.map((candidate) => candidate.riderId)))
          .orderBy(asc(schema.riders.id))
          .for('update');
        const rowsById = new Map<string, any>(lockedRows.map((row: any) => [row.id, row]));

        for (const candidate of shortlist) {
          const row = rowsById.get(candidate.riderId);
          if (!row) continue;
          if (row.verificationStatus !== 'approved' || row.suspensionReason) continue;
          if (row.availabilityStatus !== 'available') continue;
          if (row.currentActiveOrdersCount >= row.maxActiveOrders) continue;
          chosen = candidate;
          chosenRow = row;
          break;
        }
      }

      // 6. Handle Scenario: No eligible rider available. The delivery stays unassigned and the
      //    worker retries; nothing is reserved.
      if (!chosen || !chosenRow) {
        const failureReason =
          rankedCandidates.length === 0
            ? 'No approved, online riders within range with available capacity'
            : 'Candidates became unavailable or full while assigning';

        this.logger.warn(
          `No eligible rider found for order ${order.orderNumber} at outlet "${outlet.name}". ${failureReason}`,
        );

        if (existingDelivery) {
          await tx
            .update(schema.deliveries)
            .set({
              status: 'unassigned',
              riderId: null,
              offerExpiresAt: null,
              lastDispatchAttemptAt: now,
              dispatchFailureReason: failureReason,
              updatedAt: now,
            })
            .where(eq(schema.deliveries.id, existingDelivery.id));
        } else {
          await tx.insert(schema.deliveries).values({
            orderId: order.id,
            status: 'unassigned',
            lastDispatchAttemptAt: now,
            dispatchFailureReason: failureReason,
          });
        }

        return {
          assigned: false,
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: 'unassigned',
          message: failureReason,
          candidatesCount: 0,
        };
      }

      // 7. Authoritative outlet -> customer trip distance (pays the rider)
      if (!order.deliveryLatitude || !order.deliveryLongitude) {
        throw new BadRequestException(
          `Order ${order.orderNumber} is missing delivery destination coordinates`,
        );
      }

      const destLat = Number(order.deliveryLatitude);
      const destLon = Number(order.deliveryLongitude);

      if (isNaN(destLat) || isNaN(destLon)) {
        throw new BadRequestException(
          `Order ${order.orderNumber} contains invalid delivery destination coordinates`,
        );
      }

      const deliveryTripProximity = calculateRiderProximity(outletLat, outletLon, destLat, destLon);

      // Pay on the road distance measured at checkout when available.
      const checkoutRoadMeters = Number((order.deliveryAddressSnapshot as any)?.roadDistanceMeters);
      const deliveryTripDistanceMeters =
        Number.isFinite(checkoutRoadMeters) && checkoutRoadMeters > 0
          ? checkoutRoadMeters
          : deliveryTripProximity.distanceMeters;

      // 8. Reserve ONE capacity slot on the chosen rider (row is locked, count re-checked above)
      const newActiveCount = chosenRow.currentActiveOrdersCount + 1;
      await tx
        .update(schema.riders)
        .set({
          currentActiveOrdersCount: newActiveCount,
          availabilityStatus: newActiveCount >= chosenRow.maxActiveOrders ? 'busy' : chosenRow.availabilityStatus,
          updatedAt: now,
        })
        .where(eq(schema.riders.id, chosenRow.id));

      // 9. Write the assignment: the rider holds the delivery from now on ('accepted')
      let deliveryRecord;
      if (existingDelivery) {
        const [updated] = await tx
          .update(schema.deliveries)
          .set({
            riderId: chosen.riderId,
            status: 'accepted',
            distanceMeters: String(deliveryTripDistanceMeters.toFixed(2)),
            assignedAt: now,
            offerExpiresAt: null,
            lastDispatchAttemptAt: now,
            dispatchFailureReason: null,
            updatedAt: now,
          })
          .where(eq(schema.deliveries.id, existingDelivery.id))
          .returning();
        deliveryRecord = updated;
      } else {
        const [created] = await tx
          .insert(schema.deliveries)
          .values({
            orderId: order.id,
            riderId: chosen.riderId,
            status: 'accepted',
            distanceMeters: String(deliveryTripDistanceMeters.toFixed(2)),
            assignedAt: now,
            offerExpiresAt: null,
            lastDispatchAttemptAt: now,
            dispatchFailureReason: null,
          })
          .returning();
        deliveryRecord = created;
      }

      // 10. Audit entry (rider-to-restaurant distance). 'accepted' = the assignment took effect.
      await tx.insert(schema.deliveryAssignmentAttempts).values({
        orderId: order.id,
        deliveryId: deliveryRecord.id,
        riderId: chosen.riderId,
        status: 'accepted',
        distanceMeters: String(chosen.distanceMeters.toFixed(2)),
        offeredAt: now,
        respondedAt: now,
      });

      this.logger.log(
        `Assigned order ${order.orderNumber} directly to rider ${chosen.riderId} (${chosen.fullName || 'Rider'}) at ${chosen.distanceMeters.toFixed(1)}m. Active orders: ${newActiveCount}/${chosenRow.maxActiveOrders}`,
      );

      // Post-commit notifications (built now, sent only after the transaction commits)
      postCommit.riderPush = {
        riderId: chosen.riderId,
        orderId: order.id,
        deliveryId: deliveryRecord.id,
        type: 'delivery_assigned',
        title: 'New delivery assigned',
        body: isGrocery
          ? `Grocery order ${order.orderNumber} is assigned to you. Open it to see the items to buy.`
          : `Order ${order.orderNumber} is assigned to you. Head to ${outlet.name} for pickup.`,
        data: {
          orderNumber: order.orderNumber,
          distanceMeters: chosen.distanceMeters,
        },
      };

      postCommit.riderAssigned = {
        riderId: chosen.riderId,
        payload: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          deliveryId: deliveryRecord.id,
          riderId: chosen.riderId,
          distanceMeters: Number(deliveryRecord.distanceMeters),
          distanceKm: Number((Number(deliveryRecord.distanceMeters || 0) / 1000).toFixed(2)),
          assignedAt: now.toISOString(),
          outlet: { name: outlet.name, address: outlet.address || outlet.name },
        },
      };

      postCommit.statusUpdated = {
        orderId: order.id,
        deliveryId: deliveryRecord.id,
        status: 'accepted',
        orderStatus: order.status,
        updatedAt: now.toISOString(),
        message: 'A delivery partner has been assigned',
      };

      postCommit.notifyParties = { orderId: order.id, deliveryId: deliveryRecord.id, isGrocery };

      postCommit.riderAssignedPayload = {
        orderId: order.id,
        deliveryId: deliveryRecord.id,
        rider: {
          id: chosen.riderId,
          fullName: chosen.fullName,
          vehicleType: 'motorcycle',
          vehicleNumber: null,
        },
        assignedAt: now.toISOString(),
      };

      return {
        assigned: true,
        orderId: order.id,
        orderNumber: order.orderNumber,
        deliveryId: deliveryRecord.id,
        riderId: chosen.riderId,
        distanceMeters: Number(deliveryRecord.distanceMeters),
        status: deliveryRecord.status,
        message: 'Rider assigned directly',
        candidatesCount: rankedCandidates.length,
      };
    });

    if (postCommit.riderPush) {
      this.notificationService.notifyRider(postCommit.riderPush).catch((err) => {
        this.logger.warn(`Failed to dispatch assignment notification to rider: ${err?.message || err}`);
      });
    }

    if (postCommit.riderAssigned) {
      try {
        this.trackingPublisher.publishDeliveryAssigned(
          postCommit.riderAssigned.riderId,
          postCommit.riderAssigned.payload,
        );
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast assignment to rider room: ${wsErr?.message || wsErr}`);
      }
    }

    if (postCommit.riderAssignedPayload) {
      try {
        this.trackingPublisher.publishRiderAssigned(postCommit.riderAssignedPayload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast rider assigned event: ${wsErr?.message || wsErr}`);
      }
    }

    if (postCommit.statusUpdated) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommit.statusUpdated);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast assignment status: ${wsErr?.message || wsErr}`);
      }
    }

    // The customer and the restaurant are told only about a NEW assignment, after the commit.
    if (postCommit.notifyParties) {
      const { orderId: notifiedOrderId, deliveryId, isGrocery } = postCommit.notifyParties;
      this.notificationService
        .notifyCustomerForOrder?.({
          orderId: notifiedOrderId,
          type: 'rider_assigned',
          title: 'Delivery Partner Assigned',
          body: isGrocery
            ? 'A delivery partner is assigned and will buy your items.'
            : 'A delivery partner is assigned to your order and is heading to the restaurant.',
          data: { deliveryId },
        })
        ?.catch(() => undefined);
      this.notificationService
        .notifyOutletForOrder?.({
          orderId: notifiedOrderId,
          type: 'rider_assigned',
          title: 'Rider Assigned',
          body: 'A delivery partner is assigned to this order and is heading for pickup.',
          data: { deliveryId },
        })
        ?.catch(() => undefined);
    }

    return assignmentResult;
  }

  /**
   * Takes a delivery away from its rider BEFORE pickup and sends it back to dispatch. Used when
   * the rider cannot fulfil it, goes unreachable, or is no longer eligible.
   *
   * A delivery that has been picked up is never released here: the food is with the rider, so it
   * needs a person (admin operations), not another automatic assignment.
   *
   * Same lock order as assignment (orders -> deliveries -> riders). Safe to call twice: the
   * second call finds the delivery already unassigned and changes nothing, and the rider's
   * capacity is released exactly once.
   */
  async releaseDelivery(params: ReleaseDeliveryParams): Promise<ReleaseDeliveryResult> {
    const { orderId, reason, riderId, reassign = true } = params;

    const postCommit: {
      status?: Parameters<TrackingPublisherService['publishStatusUpdated']>[0];
      toRider?: { riderId: string; payload: Parameters<TrackingPublisherService['publishStatusUpdatedToRider']>[1] };
      push?: Parameters<NotificationService['notifyRider']>[0];
    } = {};

    const result = await this.db.transaction(async (tx) => {
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');
      if (!order) throw new NotFoundException(`Order with ID ${orderId} not found`);

      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');
      if (!delivery) throw new NotFoundException(`No delivery found for order ${orderId}`);

      if (riderId && delivery.riderId !== riderId) {
        // A replay after the release already happened is not an error for the original rider.
        if (!delivery.riderId && delivery.status === 'unassigned') {
          return { orderId, released: false, message: 'This delivery is already back with dispatch.' };
        }
        throw new ForbiddenException('This delivery does not belong to you');
      }

      if (delivery.status === 'unassigned') {
        return { orderId, released: false, message: 'This delivery is already back with dispatch.' };
      }

      if (delivery.status === 'picked_up' || delivery.status === 'arrived_customer') {
        throw new BadRequestException(
          'The order has already been picked up, so it cannot be reassigned automatically. Contact support so the delivery can be resolved.',
        );
      }

      if (!['assigned', 'accepted', 'at_restaurant'].includes(delivery.status)) {
        throw new BadRequestException(`A delivery in status '${delivery.status}' cannot be released.`);
      }

      if (!RiderAssignmentService.DISPATCHABLE_ORDER_STATUSES.includes(order.status)) {
        throw new BadRequestException(`Order is in status '${order.status}' and cannot be reassigned.`);
      }

      // The rider paid for these items and has them, so another rider cannot take over.
      if (order.vertical === 'grocery' && (await hasBoughtGroceries(tx, orderId))) {
        throw new BadRequestException(
          'Items for this order have already been bought, so it cannot be reassigned automatically. Contact support so the delivery can be resolved.',
        );
      }

      const now = new Date();
      const previousRiderId = delivery.riderId;

      // Release the capacity slot, once. A legacy 'assigned' offer never reserved one.
      if (previousRiderId && (delivery.status === 'accepted' || delivery.status === 'at_restaurant')) {
        const [riderRow] = await tx
          .select()
          .from(schema.riders)
          .where(eq(schema.riders.id, previousRiderId))
          .for('update');

        if (riderRow) {
          const newActiveCount = Math.max(0, riderRow.currentActiveOrdersCount - 1);
          let newAvailability = riderRow.availabilityStatus;
          if (
            riderRow.verificationStatus === 'approved' &&
            !riderRow.suspensionReason &&
            riderRow.isOnline &&
            riderRow.availabilityStatus === 'busy' &&
            newActiveCount < riderRow.maxActiveOrders
          ) {
            newAvailability = 'available';
          }
          await tx
            .update(schema.riders)
            .set({ currentActiveOrdersCount: newActiveCount, availabilityStatus: newAvailability, updatedAt: now })
            .where(eq(schema.riders.id, riderRow.id));
        }
      }

      // The previous rider is excluded from this order's next dispatch (production).
      if (previousRiderId) {
        await tx
          .update(schema.deliveryAssignmentAttempts)
          .set({ status: 'rejected', respondedAt: now, rejectionReason: reason, updatedAt: now })
          .where(
            and(
              eq(schema.deliveryAssignmentAttempts.deliveryId, delivery.id),
              eq(schema.deliveryAssignmentAttempts.riderId, previousRiderId),
              sql`${schema.deliveryAssignmentAttempts.status} IN ('accepted', 'offered')`,
            ),
          );
      }

      await tx
        .update(schema.deliveries)
        .set({
          status: 'unassigned',
          riderId: null,
          offerExpiresAt: null,
          lastDispatchAttemptAt: now,
          dispatchFailureReason: `Released: ${reason}`,
          updatedAt: now,
        })
        .where(eq(schema.deliveries.id, delivery.id));

      postCommit.status = {
        orderId,
        deliveryId: delivery.id,
        status: 'unassigned',
        orderStatus: order.status,
        updatedAt: now.toISOString(),
        message: 'Finding a new delivery partner',
      };
      if (previousRiderId) {
        postCommit.toRider = { riderId: previousRiderId, payload: postCommit.status };
        postCommit.push = {
          riderId: previousRiderId,
          orderId,
          deliveryId: delivery.id,
          type: 'offer_cancelled',
          title: 'Delivery reassigned',
          body: `Order ${order.orderNumber} is no longer assigned to you.`,
        };
      }

      this.logger.warn(
        `Released delivery ${delivery.id} (order ${order.orderNumber}) from rider ${previousRiderId ?? 'none'}: ${reason}`,
      );

      return {
        orderId,
        released: true,
        releasedRiderId: previousRiderId ?? undefined,
        message: 'Delivery released and sent back to dispatch.',
      };
    });

    if (postCommit.status) {
      try {
        this.trackingPublisher.publishStatusUpdated(postCommit.status);
        if (postCommit.toRider) {
          this.trackingPublisher.publishStatusUpdatedToRider(postCommit.toRider.riderId, postCommit.toRider.payload);
        }
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast delivery release: ${wsErr?.message || wsErr}`);
      }
    }
    if (postCommit.push) {
      this.notificationService.notifyRider(postCommit.push).catch(() => undefined);
    }

    if (result.released && reassign) {
      this.assignOrder(orderId).catch((err) => {
        this.logger.error(`Reassignment after release failed for order ${orderId}: ${err?.message || err}`);
      });
    }

    return result;
  }
}
