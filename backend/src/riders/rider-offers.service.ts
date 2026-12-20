import {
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
import { eq, and, desc } from 'drizzle-orm';
import { inArray } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { calculateRiderProximity } from '../common/utils/geo';
import { isUsableLocation } from '../users/address-location.util';
import { RidersService } from './riders.service';
import { groceryStage, loadGroceryProgress } from './grocery-progress';
import { RiderAssignmentService } from './rider-assignment.service';
import { NotificationService } from './notification.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { AdminFinanceService } from '../admin/admin-finance.service';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import {
  RejectDeliveryOfferDto,
  
} from './dto/delivery-offer.dto';
import {
  CustomerDeliveryTrackingResponse,
} from './dto/delivery-completion.dto';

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
  ) {}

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
        vertical: d.order.vertical,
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
   *
   * Compatibility for older rider builds only. Deliveries are assigned directly, so there is
   * nothing to accept: this just confirms that the rider already holds the delivery.
   */
  async acknowledgeAssignment(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);
    const delivery = await this.db.query.deliveries.findFirst({
      where: eq(schema.deliveries.orderId, orderId),
    });
    if (!delivery) throw new NotFoundException(`No delivery found for order ${orderId}`);
    if (delivery.riderId !== rider.id) {
      throw new ForbiddenException('This delivery is not assigned to you');
    }
    return {
      orderId,
      deliveryId: delivery.id,
      status: delivery.status,
      message: 'This delivery is already assigned to you',
    };
  }

  /**
   * POST /api/v1/riders/orders/:orderId/reject
   *
   * Dispatch assigns deliveries directly, so there is nothing to "reject". This remains as the way
   * for the assigned rider to say they cannot fulfil a delivery BEFORE pickup (breakdown, emergency):
   * capacity is released once, this rider is excluded from the order's next dispatch, and the
   * delivery goes back to automatic dispatch. After pickup it is refused and needs support.
   */
  async rejectOffer(userId: string, orderId: string, dto: RejectDeliveryOfferDto) {
    const rider = await this.getRiderForUser(userId);

    const result = await this.riderAssignmentService.releaseDelivery({
      orderId,
      riderId: rider.id,
      reason: dto.reason?.trim() ? `Rider could not fulfil: ${dto.reason.trim()}` : 'Rider could not fulfil the delivery',
    });

    return {
      orderId,
      status: result.released ? 'released' : 'already_released',
      message: result.released
        ? 'Delivery released. We are finding another delivery partner.'
        : result.message,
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
   * Confirm rider arrival at restaurant (accepted -> at_restaurant).
   * For grocery this starts shopping.
   */
  async confirmArrival(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);
    const target = await this.db.query.orders.findFirst({
      where: eq(schema.orders.id, orderId),
      columns: { vertical: true },
    });
    if (target?.vertical === 'grocery') return this.startGroceryShopping(rider.id, userId, orderId);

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

  /** Grocery: delivery accepted -> at_restaurant and order confirmed -> preparing. Safe to repeat. */
  private async startGroceryShopping(riderId: string, userId: string, orderId: string) {
    const { response, payload } = await this.db.transaction(async (tx) => {
      // Order, then delivery: the lock order every other flow uses.
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');
      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');
      if (!order || !delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== riderId) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      const result = {
        orderId,
        deliveryId: delivery.id,
        status: 'at_restaurant' as const,
        message: 'Shopping started',
      };
      const stage = groceryStage(order.status, delivery.status);
      if (stage === 'shopping') return { response: result, payload: null };
      if (stage !== 'rider_assigned') {
        throw new BadRequestException(
          `Cannot start shopping (order '${order.status}', delivery '${delivery.status}').`,
        );
      }

      const now = new Date();
      await tx
        .update(schema.deliveries)
        .set({ status: 'at_restaurant', updatedAt: now })
        .where(eq(schema.deliveries.id, delivery.id));
      // Already 'preparing' when an earlier rider started and gave the order up.
      if (order.status === 'confirmed') {
        await tx
          .update(schema.orders)
          .set({ status: 'preparing', updatedAt: now })
          .where(eq(schema.orders.id, orderId));
        await tx.insert(schema.orderStatusHistory).values({
          orderId,
          previousStatus: 'confirmed',
          newStatus: 'preparing',
          changedByUserId: userId,
          reason: 'Rider started shopping',
        });
      }
      return {
        response: result,
        payload: {
          orderId,
          deliveryId: delivery.id,
          status: 'at_restaurant',
          orderStatus: 'preparing',
          updatedAt: now.toISOString(),
          message: 'Your delivery partner is shopping for your items',
        },
      };
    });

    if (payload) {
      try {
        this.trackingPublisher.publishStatusUpdated(payload);
      } catch (wsErr: any) {
        this.logger.warn(`Failed to broadcast shopping started: ${wsErr?.message || wsErr}`);
      }
    }
    return response;
  }

  /**
   * POST /api/v1/riders/orders/:orderId/pickup
   * Confirm order pickup from kitchen (at_restaurant -> picked_up).
   * Only the assigned rider may do this, and only once the kitchen has marked the order
   * ready_for_pickup. The order is locked before the delivery (the same order every other
   * flow uses) and moved with a compare-and-set, so a concurrent cancellation or rejection
   * can never be overwritten.
   * For grocery this ends shopping: no kitchen marks it ready, so every item must be on a bill.
   */
  async confirmPickup(userId: string, orderId: string) {
    const rider = await this.getRiderForUser(userId);

    let postCommitStatusPayload:
      | Parameters<TrackingPublisherService['publishStatusUpdated']>[0]
      | null = null;

    const txResult = await this.db.transaction(async (tx) => {
      // Lock order, then delivery (restaurant reject, customer cancel and claim use this order).
      const [order] = await tx
        .select()
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');

      const [delivery] = await tx
        .select()
        .from(schema.deliveries)
        .where(eq(schema.deliveries.orderId, orderId))
        .for('update');

      if (!order || !delivery) throw new NotFoundException('Delivery not found');
      if (delivery.riderId !== rider.id) {
        throw new ForbiddenException('Delivery does not belong to you');
      }

      const isGrocery = order.vertical === 'grocery';
      if (isGrocery && delivery.status === 'picked_up') {
        return {
          orderId,
          deliveryId: delivery.id,
          status: delivery.status,
          pickedUpAt: delivery.pickedUpAt,
          message: 'Shopping is already finished',
        };
      }

      if (delivery.status !== 'at_restaurant') {
        throw new BadRequestException(
          `Cannot mark picked up from status '${delivery.status}'. Must be 'at_restaurant'.`,
        );
      }

      const readyStatus = isGrocery ? 'preparing' : 'ready_for_pickup';
      if (isGrocery) {
        const { items } = await loadGroceryProgress(tx, orderId);
        const missing = items.filter((item) => item.remainingQuantity > 0);
        if (missing.length > 0) {
          throw new ConflictException({
            message: `Items are still missing: ${missing.map((item) => `${item.remainingQuantity} x ${item.name}`).join(', ')}.`,
            error: 'GROCERY_ITEMS_MISSING', // the error filter sends this as `details`
          });
        }
      }

      if (order.status !== readyStatus) {
        throw new ConflictException(
          !isGrocery && (order.status === 'confirmed' || order.status === 'preparing')
            ? 'The restaurant has not marked this order ready for pickup yet. Wait for it to be ready.'
            : `This order can no longer be picked up (order status '${order.status}').`,
        );
      }

      const now = new Date();

      // Compare-and-set on the status validated above. If anything moved the order since, the
      // whole transaction (including the delivery update below) is rolled back.
      const advanced = await tx
        .update(schema.orders)
        .set({
          status: 'out_for_delivery',
          updatedAt: now,
        })
        .where(and(eq(schema.orders.id, orderId), eq(schema.orders.status, readyStatus)))
        .returning({ id: schema.orders.id });

      if (advanced.length === 0) {
        throw new ConflictException('This order was just updated. Refresh and try again.');
      }

      const [updated] = await tx
        .update(schema.deliveries)
        .set({
          status: 'picked_up',
          pickedUpAt: now,
          updatedAt: now,
        })
        .where(and(eq(schema.deliveries.id, delivery.id), eq(schema.deliveries.status, 'at_restaurant')))
        .returning();

      if (!updated) {
        throw new ConflictException('This delivery was just updated. Refresh and try again.');
      }

      // Order status history audit (previous status is the real one validated above)
      await tx.insert(schema.orderStatusHistory).values({
        orderId,
        previousStatus: order.status,
        newStatus: 'out_for_delivery',
        changedByUserId: userId,
        reason: isGrocery ? 'Rider bought all items' : 'Picked up by delivery rider',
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

    if (!postCommitStatusPayload) return txResult; // a repeated grocery finish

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
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string; isGrocery?: boolean };
    } = {};

    const txResult = await this.db.transaction(async (tx) => {
      // Lock order, then delivery (then the rider inside finalizeDelivery): the one lock order every
      // flow uses, so completion cannot deadlock with cancellation, pickup or dispatch.
      await tx
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');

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
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string; isGrocery?: boolean };
    } = {};

    const txResult = await this.db.transaction(async (tx) => {
      // Order first, then delivery (then rider): the same lock order as every other flow.
      const [order] = await tx
        .select({ id: schema.orders.id, customerId: schema.orders.customerId })
        .from(schema.orders)
        .where(eq(schema.orders.id, orderId))
        .for('update');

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
    customerPush?: { orderId: string; deliveryId: string; orderNumber?: string; isGrocery?: boolean };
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
          body: `${
            postCommit.customerPush.orderNumber
              ? `Order ${postCommit.customerPush.orderNumber}`
              : 'Your order'
          } has been delivered.${postCommit.customerPush.isGrocery ? '' : ' Enjoy your meal!'}`,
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
      customerPush?: { orderId: string; deliveryId: string; orderNumber?: string; isGrocery?: boolean };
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
        vertical: schema.orders.vertical,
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
          isGrocery: order?.vertical === 'grocery',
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
      vertical: order.vertical,
      groceryStage:
        order.vertical === 'grocery' ? groceryStage(order.status, delivery?.status) : null,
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

