import {
  Optional,
  Injectable,
  Inject,
  NotFoundException,
  BadRequestException,
  ConflictException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, desc, inArray, sql } from 'drizzle-orm';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { isUsableLocation } from '../users/address-location.util';
import { ServiceZonesService } from '../service-zones/service-zones.service';
import { estimateDeliveryEta } from '../common/utils/delivery-eta';
import { calculateDistanceKm } from '../common/utils/geo';
import { CheckoutDto, CancelOrderDto, OrderPaginationDto } from './dto/order.dto';
import { CartService } from './cart.service';
import { PaymentsService } from '../payments/payments.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { RiderOffersService } from '../riders/rider-offers.service';
import { NotificationService } from '../riders/notification.service';
import { RoutingService } from '../routing/routing.service';
import { computeTaxes } from '../common/utils/taxes';
import { PromotionsService } from '../promotions/promotions.service';

/**
 * Typical ratio of road distance to straight-line distance in Indian cities. Used only when the
 * routing provider is down, to estimate the delivery distance instead of refusing every checkout.
 */
const ROAD_DETOUR_FACTOR = 1.4;
import { assertOnlinePaymentsEnabled } from '../payments/online-payments';
import { DEFAULT_VERTICAL, isGrocery } from '../common/vertical';
import type { Vertical } from '../database/schema/enums';
import { assertGroceryCheckoutEnabled } from '../grocery/grocery-checkout-flag';

const ORDER_ITEM_NAME_MAX = 100;

/** Frozen order line name. The pack size is part of it, so the shop and rider see what to pack. */
export function orderItemName(item: { name: string; packSize?: string | null }): string {
  if (!item.packSize) return item.name;
  const suffix = ` (${item.packSize})`;
  return item.name.slice(0, ORDER_ITEM_NAME_MAX - suffix.length) + suffix;
}

@Injectable()
export class OrdersService {
  private readonly logger = new Logger(OrdersService.name);

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    private readonly cartService: CartService,
    private readonly paymentsService: PaymentsService,
    private readonly trackingPublisher: TrackingPublisherService,
    private readonly financialSettingsService: FinancialSettingsService,
    private readonly riderOffersService: RiderOffersService,
    private readonly routingService: RoutingService,
    @Optional()
    private readonly serviceZones?: ServiceZonesService,
    @Optional()
    private readonly promotionsService?: PromotionsService,
    @Optional()
    private readonly notificationService?: NotificationService,
  ) {}

  /**
   * Generates a unique human-friendly order number (e.g. FL-20261027-4821)
   */
  generateOrderNumber(): string {
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomSuffix = Math.floor(1000 + Math.random() * 9000);
    return `FL-${dateStr}-${randomSuffix}`;
  }

  /**
   * Transactional Checkout Flow
   * Validates cart, outlet status, live prices, address ownership, creates immutable snapshots,
   * records pending payment, and empties cart.
   */
  async checkout(customerId: string, dto: CheckoutDto) {
    const vertical = dto.vertical ?? DEFAULT_VERTICAL;
    const grocery = vertical === 'grocery';
    const place = grocery ? 'shop' : 'restaurant';
    const outletText = grocery ? 'shop' : 'restaurant outlet';

    // 1. Check idempotency if key provided
    if (dto.idempotencyKey) {
      const existingOrder = await this.db.query.orders.findFirst({
        where: eq(schema.orders.idempotencyKey, dto.idempotencyKey),
        with: {
          items: true,
          outlet: true,
        },
      });

      if (existingOrder) {
        if (existingOrder.customerId !== customerId || isGrocery(existingOrder) !== grocery) {
          throw new ConflictException('Idempotency key collision.');
        }
        return {
          id: existingOrder.id,
          vertical: existingOrder.vertical,
          orderNumber: existingOrder.orderNumber,
          status: existingOrder.status,
          itemTotal: existingOrder.itemTotal,
          deliveryFee: existingOrder.deliveryFee,
          taxAmount: existingOrder.taxAmount,
          discountAmount: existingOrder.discountAmount,
          totalPayable: existingOrder.totalPayable,
          deliveryAddressSnapshot: existingOrder.deliveryAddressSnapshot,
          placedAt: existingOrder.placedAt,
          items: existingOrder.items,
          outlet: existingOrder.outlet,
        };
      }
    }

    if (grocery) assertGroceryCheckoutEnabled(process.env.GROCERY_CHECKOUT_ENABLED);

    // Online payment is the only payment method: create no order that cannot be paid.
    assertOnlinePaymentsEnabled(process.env.ONLINE_PAYMENTS_ENABLED, process.env.NODE_ENV);

    // 2. Load and validate current cart with authoritative prices
    const cart = await this.cartService.getCart(customerId, undefined, vertical);

    if (!cart || cart.items.length === 0) {
      throw new BadRequestException('Your cart is empty.');
    }

    if (!cart.isOutletOperational) {
      throw new BadRequestException(
        `This ${outletText} is currently not accepting orders or is inactive.`,
      );
    }

    // Check for any unavailable items
    const unavailableItem = cart.items.find((i) => !i.isAvailable);
    if (unavailableItem) {
      throw new BadRequestException(
        `Item '${unavailableItem.name}' is currently unavailable. Please update your cart.`,
      );
    }

    // 3. Validate customer delivery address
    const address = await this.db.query.customerAddresses.findFirst({
      where: and(
        eq(schema.customerAddresses.id, dto.deliveryAddressId),
        eq(schema.customerAddresses.userId, customerId),
      ),
    });

    if (!address) {
      throw new NotFoundException(
        'Delivery address not found or does not belong to your account.',
      );
    }

    // 4. Authoritative Delivery Radius Enforcement
    const outlet = await this.db.query.restaurantOutlets.findFirst({
      where: eq(schema.restaurantOutlets.id, cart.outletId),
    });

    if (!outlet) {
      throw new NotFoundException('Restaurant outlet not found.');
    }

    if (
      outlet.latitude == null ||
      outlet.longitude == null ||
      outlet.latitude === '' ||
      outlet.longitude === ''
    ) {
      throw new BadRequestException(
        'Restaurant outlet location coordinates are not configured.',
      );
    }

    if (
      address.latitude == null ||
      address.longitude == null ||
      address.latitude === '' ||
      address.longitude === ''
    ) {
      throw new BadRequestException(
        'Selected delivery address is missing location coordinates.',
      );
    }

    if (!isUsableLocation(address.latitude, address.longitude)) {
      throw new BadRequestException(
        'Please confirm this delivery address on the map before placing the order.',
      );
    }

    if (this.serviceZones) {
      await this.serviceZones.assertServiceable(
        address.latitude,
        address.longitude,
        "We don't deliver to this address yet. Fleet24 currently delivers only inside its service areas.",
      );
      await this.serviceZones.assertServiceable(
        outlet.latitude,
        outlet.longitude,
        `This ${place} is outside our current service areas and cannot take orders.`,
      );
    }

    const outletLat = Number(outlet.latitude);
    const outletLon = Number(outlet.longitude);
    const destLat = Number(address.latitude);
    const destLon = Number(address.longitude);

    if (isNaN(outletLat) || isNaN(outletLon) || isNaN(destLat) || isNaN(destLon)) {
      throw new BadRequestException('Delivery radius verification failed: Invalid location coordinates');
    }

    if (outlet.deliveryRadiusKm != null && outlet.deliveryRadiusKm !== '') {
      const parsedRadius =
        typeof outlet.deliveryRadiusKm === 'number'
          ? outlet.deliveryRadiusKm
          : parseFloat(outlet.deliveryRadiusKm);
      if (isNaN(parsedRadius) || !isFinite(parsedRadius) || parsedRadius <= 0) {
        throw new BadRequestException(
          `Delivery radius verification failed: Invalid configured delivery radius: '${outlet.deliveryRadiusKm}'.`,
        );
      }
    }

    // Resolve authoritative admin financial and serviceability settings
    const activeSettings = await this.financialSettingsService.getActiveSettings();
    const adminMaxRoadDistanceMeters =
      activeSettings.settings?.deliveryServiceability?.maxRoadDistanceMeters;

    // Option A: Active Admin road-distance limit is authoritative across platform (default 3000m).
    // Individual outlet deliveryRadiusKm cannot override the platform serviceability threshold.
    const maxRoadDistanceMeters = adminMaxRoadDistanceMeters ?? 3000;

    const maxDistanceKm = maxRoadDistanceMeters / 1000;

    // Stage 1: Fast Haversine straight-line pruning (mathematical lower bound: D_straight <= D_road)
    let straightLineKm = 0;
    try {
      straightLineKm = this.routingService.getStraightLineDistanceKm(
        { latitude: outletLat, longitude: outletLon },
        { latitude: destLat, longitude: destLon },
      );
    } catch (geoErr: unknown) {
      const msg = geoErr instanceof Error ? geoErr.message : 'Invalid location coordinates';
      throw new BadRequestException(`Delivery radius verification failed: ${msg}`);
    }

    if (straightLineKm > maxDistanceKm + 1e-6) {
      this.logger.warn(
        `Checkout rejected (Stage 1 straight-line): Address ${address.id} is ${straightLineKm.toFixed(2)} km from outlet ${outlet.id} (max allowed: ${maxDistanceKm.toFixed(1)} km)`,
      );
      throw new BadRequestException(
        `This ${place} does not deliver to your selected address. Please choose another delivery address.`,
      );
    }

    // Stage 2: Authoritative Google Routes Road-Distance Verification
    let routeResult: {
      distanceMeters: number | null;
      durationSeconds: number | null;
      provider: string;
      status: string;
      errorMessage?: string;
    };
    try {
      routeResult = await this.routingService.getRoute({
        origin: { latitude: outletLat, longitude: outletLon },
        destination: { latitude: destLat, longitude: destLon },
      });
    } catch (routeErr: unknown) {
      routeResult = {
        distanceMeters: null,
        durationSeconds: null,
        provider: 'google',
        status: 'ERROR',
        errorMessage: routeErr instanceof Error ? routeErr.message : String(routeErr),
      };
    }

    // No road route exists to this point (e.g. across water): genuinely undeliverable.
    if (routeResult.status === 'ZERO_RESULTS' || routeResult.status === 'OUT_OF_BOUNDS') {
      this.logger.warn(
        `Checkout rejected: no road route (status=${routeResult.status}) from outlet ${outlet.id} to address ${address.id}`,
      );
      throw new BadRequestException(
        `This ${place} does not deliver to your selected address. Please choose another delivery address.`,
      );
    }

    // Routing provider outage (bad key, quota, timeout, network). Do not block every checkout:
    // the address already passed the straight-line check above, so estimate the road distance
    // from it (city road-detour factor), capped at the platform limit, and record the fallback.
    if (routeResult.status !== 'OK' || routeResult.distanceMeters === null) {
      const estimatedMeters = Math.min(
        Math.round(straightLineKm * 1000 * ROAD_DETOUR_FACTOR),
        maxRoadDistanceMeters,
      );
      this.logger.error(
        `Checkout routing unavailable (status=${routeResult.status}, error=${routeResult.errorMessage}); ` +
          `using straight-line estimate ${estimatedMeters}m for outlet ${outlet.id} -> address ${address.id}`,
      );
      routeResult = {
        distanceMeters: estimatedMeters,
        durationSeconds: null,
        provider: 'straight_line_estimate',
        status: 'OK',
      };
    }

    const roadDistanceMeters = routeResult.distanceMeters as number;

    if (roadDistanceMeters > maxRoadDistanceMeters) {
      this.logger.warn(
        `Checkout rejected (Stage 2 road distance): Address ${address.id} road distance is ${(roadDistanceMeters / 1000).toFixed(2)} km from outlet ${outlet.id} (max allowed: ${maxDistanceKm.toFixed(1)} km)`,
      );
      throw new BadRequestException(
        `This ${place} does not deliver to your selected address. Please choose another delivery address.`,
      );
    }

    const validatedDistanceMeters = roadDistanceMeters;
    const validatedDistanceKm = validatedDistanceMeters / 1000;

    // Frozen immutable address & routing snapshot
    const deliveryAddressSnapshot = {
      label: address.label,
      addressLine1: address.addressLine1,
      addressLine2: address.addressLine2,
      landmark: address.landmark,
      city: address.city,
      postalCode: address.postalCode,
      latitude: address.latitude,
      longitude: address.longitude,
      roadDistanceMeters: validatedDistanceMeters,
      durationSeconds: routeResult.durationSeconds,
      // Delivery time promised at checkout, kept with the order so it does not change later.
      deliveryEta: estimateDeliveryEta({
        travelSeconds: routeResult.durationSeconds,
        straightLineMeters:
          calculateDistanceKm(outletLat, outletLon, Number(address.latitude), Number(address.longitude)) * 1000,
        settings: activeSettings.settings?.deliveryServiceability,
        vertical,
      }),
      policyVersionId: activeSettings.versionId,
      policyVersionNumber: activeSettings.versionNumber,
      routingProvider: routeResult.provider,
    };

    const orderNumber = this.generateOrderNumber();

    // 5. Atomic Transaction for Order Creation with Row-Level Customer Locking
    try {
      return await this.db.transaction(async (tx) => {
        // 5A. Lock customer row FOR UPDATE to eliminate concurrent checkout entitlement race conditions
        const [lockedCustomer] = await tx
          .select({ id: schema.users.id, isActive: schema.users.isActive })
          .from(schema.users)
          .where(eq(schema.users.id, customerId))
          .for('update');

        if (!lockedCustomer) {
          throw new NotFoundException('Customer account not found');
        }
        if (lockedCustomer.isActive === false) {
          throw new BadRequestException('This account is closed.');
        }

        // 5B. Priority 2: Re-check idempotency key under the customer lock before processing cart
        if (dto.idempotencyKey) {
          const existingOrder = await tx.query.orders.findFirst({
            where: eq(schema.orders.idempotencyKey, dto.idempotencyKey),
            with: {
              items: true,
              outlet: true,
            },
          });

          if (existingOrder) {
            if (existingOrder.customerId !== customerId || isGrocery(existingOrder) !== grocery) {
              throw new ConflictException('Idempotency key collision.');
            }
            return {
              id: existingOrder.id,
              vertical: existingOrder.vertical,
              orderNumber: existingOrder.orderNumber,
              status: existingOrder.status,
              itemTotal: existingOrder.itemTotal,
              deliveryFee: existingOrder.deliveryFee,
              taxAmount: existingOrder.taxAmount,
              discountAmount: existingOrder.discountAmount,
              totalPayable: existingOrder.totalPayable,
              deliveryAddressSnapshot: existingOrder.deliveryAddressSnapshot,
              placedAt: existingOrder.placedAt,
              items: existingOrder.items,
              outlet: existingOrder.outlet,
              paymentStatus: 'pending',
              paymentInstructions: 'Prepaid order created. Awaiting payment gateway confirmation.',
            };
          }
        }

        // 5C. Authoritative Customer Concurrency Invariant: One Active Order Per Customer Per Section
        // A customer may only have one order per section occupying active fulfillment ('placed', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery').
        const [activeOrder] = await tx
          .select({
            id: schema.orders.id,
            orderNumber: schema.orders.orderNumber,
            status: schema.orders.status,
            placedAt: schema.orders.placedAt,
            totalPayable: schema.orders.totalPayable,
          })
          .from(schema.orders)
          .where(
            and(
              eq(schema.orders.customerId, customerId),
              eq(schema.orders.vertical, vertical),
              inArray(schema.orders.status, [...schema.ACTIVE_FULFILLMENT_ORDER_STATUSES]),
            ),
          )
          .limit(1);

        if (activeOrder) {
          throw new ConflictException({
            statusCode: HttpStatus.CONFLICT,
            error: 'Conflict',
            code: 'ACTIVE_ORDER_IN_PROGRESS',
            message: `You already have an active order #${activeOrder.orderNumber} (${activeOrder.status}). You can place another order once it is delivered or cancelled.`,
            activeOrder: {
              id: activeOrder.id,
              orderNumber: activeOrder.orderNumber,
              status: activeOrder.status,
              placedAt: activeOrder.placedAt,
              totalPayable: activeOrder.totalPayable,
            },
          });
        }

        // 5D. Priority 1: Re-read authoritative cart state using transactional connection
        // Detects when the cart has already been consumed by another concurrent checkout
        const txCart = await this.cartService.getCart(customerId, tx, vertical);
        if (!txCart || txCart.items.length === 0) {
          throw new BadRequestException('Your cart is empty or has already been checked out.');
        }

        if (!txCart.isOutletOperational) {
          throw new BadRequestException(
            `This ${outletText} is currently not accepting orders or is inactive.`,
          );
        }

        const unavailableItem = txCart.items.find((i) => !i.isAvailable);
        if (unavailableItem) {
          throw new BadRequestException(
            `Item '${unavailableItem.name}' is currently unavailable. Please update your cart.`,
          );
        }

        if (txCart.outletId !== cart.outletId) {
          throw new BadRequestException('Cart items have changed. Please review your cart.');
        }

        // 5D. Verify policy version consistency within the transaction boundary under shared lock
        // If an Admin published or scheduled a new policy version during the external Google call,
        // re-verify distance eligibility under the newly active policy using the transactional connection.
        const currentActiveSettings = await this.financialSettingsService.getActiveSettings(tx, {
          lock: 'for_share',
        });
        let effectiveSettings = activeSettings;

        if (currentActiveSettings.versionId !== activeSettings.versionId) {
          this.logger.warn(
            `Checkout detected concurrent policy version update: from ${activeSettings.versionId} (v${activeSettings.versionNumber}) to ${currentActiveSettings.versionId} (v${currentActiveSettings.versionNumber}). Re-evaluating eligibility.`,
          );

          const currentMaxRoadDistanceMeters =
            currentActiveSettings.settings?.deliveryServiceability?.maxRoadDistanceMeters ?? 3000;

          if (validatedDistanceMeters > currentMaxRoadDistanceMeters) {
            throw new BadRequestException(
              `Delivery settings have been updated and this address (${(validatedDistanceMeters / 1000).toFixed(1)} km) is no longer within the allowed delivery limit (${(currentMaxRoadDistanceMeters / 1000).toFixed(1)} km). Please choose another delivery address.`,
            );
          }

          effectiveSettings = currentActiveSettings;
          deliveryAddressSnapshot.policyVersionId = currentActiveSettings.versionId;
          deliveryAddressSnapshot.policyVersionNumber = currentActiveSettings.versionNumber;
        }

        // 5E. Recalculate authoritative delivery fee using effective settings under customer row lock
        const cfg = effectiveSettings.settings.customerDeliveryFee;

        // Count prior eligible orders under lock (including active placed/confirmed orders)
        const eligibleStatuses = cfg.cancelledOrdersConsumeFreeQuota
          ? ['delivered', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery', 'cancelled']
          : ['delivered', 'confirmed', 'preparing', 'ready_for_pickup', 'out_for_delivery'];

        const [orderCountResult] = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(schema.orders)
          .where(
            and(
              eq(schema.orders.customerId, customerId),
              inArray(schema.orders.status, eligibleStatuses as any),
            ),
          );

        const priorCount = orderCountResult?.count ?? 0;
        const feeResult = this.financialSettingsService.calculateCustomerDeliveryFee({
          settings: effectiveSettings.settings,
          priorEligibleOrdersCount: priorCount,
          distanceKm: validatedDistanceKm,
        });

        const deliveryFee = feeResult.deliveryFee;

        // 5F. Coupon: re-check under a row lock so usage limits cannot be overrun by parallel orders
        let discountAmount = 0;
        let redeemedPromotionId: string | null = null;
        if (txCart.promo && this.promotionsService) {
          const promoCheck = await this.promotionsService.evaluate({
            promotionId: txCart.promo.promotionId,
            customerId,
            itemTotal: txCart.itemTotal,
            client: tx,
            lock: true,
          });
          if (txCart.promo.applied && !promoCheck?.applied) {
            throw new BadRequestException(
              `Coupon ${txCart.promo.code} can no longer be used: ${promoCheck?.message ?? 'it is not available'}. Remove it and try again.`,
            );
          }
          if (promoCheck?.applied) {
            discountAmount = promoCheck.discountAmount;
            redeemedPromotionId = promoCheck.promotionId;
          }
        }

        const taxAmount = computeTaxes({
          itemTotal: txCart.itemTotal,
          deliveryFee,
          discountAmount,
          settings: effectiveSettings.settings,
        }).taxAmount;
        const totalPayable = this.cartService.toMoney(
          txCart.itemTotal + deliveryFee + taxAmount - discountAmount,
        );

        // Create master order
        const [order] = await tx
          .insert(schema.orders)
          .values({
            orderNumber,
            customerId,
            vertical,
            outletId: txCart.outletId,
            status: 'pending_payment',
            itemTotal: txCart.itemTotal.toFixed(2),
            deliveryFee: deliveryFee.toFixed(2),
            taxAmount: taxAmount.toFixed(2),
            discountAmount: discountAmount.toFixed(2),
            totalPayable: totalPayable.toFixed(2),
            deliveryAddressSnapshot,
            deliveryLatitude: address.latitude,
            deliveryLongitude: address.longitude,
            customerInstructions: dto.customerInstructions || null,
            idempotencyKey: dto.idempotencyKey || null,
            placedAt: new Date(),
          })
          .returning();

        if (redeemedPromotionId && this.promotionsService) {
          await this.promotionsService.recordRedemption(tx, {
            promotionId: redeemedPromotionId,
            customerId,
            orderId: order.id,
            discountAmount,
          });
        }

        // Create frozen order item snapshots
        for (const item of txCart.items) {
          await tx.insert(schema.orderItems).values({
            orderId: order.id,
            menuItemId: item.menuItemId,
            itemName: orderItemName(item),
            unitPrice: item.unitPrice.toFixed(2),
            quantity: item.quantity,
            totalPrice: item.totalPrice.toFixed(2),
          });
        }

        // Initial order status history
        await tx.insert(schema.orderStatusHistory).values({
          orderId: order.id,
          previousStatus: null,
          newStatus: 'pending_payment',
          changedByUserId: customerId,
          reason: 'Order placed by customer, awaiting payment',
        });

        // Prepare initial payment intent record (Prepaid pending payment)
        await tx.insert(schema.payments).values({
          orderId: order.id,
          provider: 'pending_gateway',
          amount: totalPayable.toFixed(2),
          currency: 'INR',
          status: 'pending',
          idempotencyKey: dto.idempotencyKey ? `pay_${dto.idempotencyKey}` : null,
        });

        // Clear the cart that was checked out; the other section's cart stays
        await tx
          .delete(schema.customerCarts)
          .where(
            and(eq(schema.customerCarts.customerId, customerId), eq(schema.customerCarts.vertical, vertical)),
          );

        return {
          id: order.id,
          vertical: order.vertical,
          orderNumber: order.orderNumber,
          status: order.status,
          itemTotal: order.itemTotal,
          deliveryFee: order.deliveryFee,
          taxAmount: order.taxAmount,
          discountAmount: order.discountAmount,
          totalPayable: order.totalPayable,
          deliveryAddressSnapshot: order.deliveryAddressSnapshot,
          placedAt: order.placedAt,
          paymentStatus: 'pending',
          paymentInstructions: 'Prepaid order created. Awaiting payment gateway confirmation.',
        };
      });
    } catch (err: any) {
      // Priority 2: Safely handle concurrent same-key idempotency collisions
      // If a concurrent transaction committed with the exact same idempotency key,
      // PostgreSQL throws 23505 (unique_violation) on orders_idempotency_key_idx.
      const rawKey = dto.idempotencyKey;
      const isIdempotencyKeyViolation =
        err?.code === '23505' &&
        !!rawKey &&
        ((typeof err?.detail === 'string' && err.detail.includes('idempotency_key')) ||
          (typeof err?.constraint === 'string' && err.constraint.includes('idempotency_key')) ||
          (typeof err?.message === 'string' && err.message.includes('idempotency_key')));

      if (isIdempotencyKeyViolation && rawKey) {
        this.logger.warn(
          `Idempotency collision caught on unique constraint for key ${rawKey}. Resolving committed order.`,
        );

        const existingOrder = await this.db.query.orders.findFirst({
          where: eq(schema.orders.idempotencyKey, rawKey),
          with: {
            items: true,
            outlet: true,
          },
        });

        if (existingOrder) {
          if (existingOrder.customerId !== customerId || isGrocery(existingOrder) !== grocery) {
            throw new ConflictException('Idempotency key collision.');
          }
          return {
            id: existingOrder.id,
            vertical: existingOrder.vertical,
            orderNumber: existingOrder.orderNumber,
            status: existingOrder.status,
            itemTotal: existingOrder.itemTotal,
            deliveryFee: existingOrder.deliveryFee,
            taxAmount: existingOrder.taxAmount,
            discountAmount: existingOrder.discountAmount,
            totalPayable: existingOrder.totalPayable,
            deliveryAddressSnapshot: existingOrder.deliveryAddressSnapshot,
            placedAt: existingOrder.placedAt,
            items: existingOrder.items,
            outlet: existingOrder.outlet,
            paymentStatus: 'pending',
            paymentInstructions: 'Prepaid order created. Awaiting payment gateway confirmation.',
          };
        }
      }

      throw err;
    }
  }

  /**
   * Retrieves order history for the authenticated customer, one section at a time
   */
  async listCustomerOrders(customerId: string, query: OrderPaginationDto) {
    const limit = query.limit || 20;
    const offset = ((query.page || 1) - 1) * limit;

    // Fetch orders with relations
    const customerOrders = await this.db.query.orders.findMany({
      where: and(
        eq(schema.orders.customerId, customerId),
        eq(schema.orders.vertical, query.vertical ?? DEFAULT_VERTICAL),
      ),
      limit,
      offset,
      orderBy: [desc(schema.orders.createdAt)],
      with: {
        outlet: {
          with: {
            restaurant: true,
          },
        },
        items: true,
      },
    });

    // Fetch payments for these orders to attach refund details
    const orderIds = customerOrders.map((o) => o.id);
    const orderPayments =
      orderIds.length > 0
        ? await this.db.query.payments.findMany({
            where: inArray(schema.payments.orderId, orderIds),
            with: {
              refunds: true,
            },
          })
        : [];

    const paymentMap = new Map(orderPayments.map((p) => [p.orderId, p]));

    return {
      page: query.page,
      limit,
      orders: customerOrders.map((o) => {
        const payment = paymentMap.get(o.id);
        const latestRefund =
          payment?.refunds && payment.refunds.length > 0 ? payment.refunds[0] : null;

        return {
          id: o.id,
          vertical: o.vertical,
          orderNumber: o.orderNumber,
          restaurantName: o.outlet?.restaurant?.name || 'Restaurant',
          outletName: o.outlet?.name || 'Outlet',
          status: o.status,
          totalPayable: o.totalPayable,
          itemCount: o.items?.length || 0,
          createdAt: o.createdAt,
          paymentStatus: payment?.status || 'pending',
          refund: latestRefund
            ? {
                amount: latestRefund.amount,
                status: latestRefund.status,
                reason: latestRefund.reason,
                refundId: latestRefund.providerRefundId,
                createdAt: latestRefund.createdAt,
              }
            : null,
        };
      }),
    };
  }

  /**
   * Retrieves full details of a specific order
   */
  async getCustomerOrderDetails(customerId: string, orderId: string) {
    const order = await this.db.query.orders.findFirst({
      where: and(
        eq(schema.orders.id, orderId),
        eq(schema.orders.customerId, customerId),
      ),
      with: {
        outlet: {
          with: {
            restaurant: true,
          },
        },
        items: true,
        statusHistory: {
          orderBy: [desc(schema.orderStatusHistory.createdAt)],
        },
      },
    });

    if (!order) {
      throw new NotFoundException(`Order with ID '${orderId}' not found.`);
    }

    // Attach payment & refund details if available
    const payment = await this.db.query.payments.findFirst({
      where: eq(schema.payments.orderId, order.id),
      with: {
        refunds: true,
      },
    });

    return {
      ...order,
      payment: payment
        ? {
            id: payment.id,
            provider: payment.provider,
            amount: payment.amount,
            status: payment.status,
            paidAt: payment.paidAt,
            refunds: payment.refunds || [],
          }
        : null,
    };
  }

  /**
   * Customer Order Cancellation
   * Allowed only before preparation commences (in 'pending_payment' or 'placed' state).
   */
  async cancelOrder(customerId: string, orderId: string, dto: CancelOrderDto) {
    const order = await this.db.query.orders.findFirst({
      where: and(
        eq(schema.orders.id, orderId),
        eq(schema.orders.customerId, customerId),
      ),
    });

    if (!order) {
      throw new NotFoundException(`Order with ID '${orderId}' not found.`);
    }

    // Cancellation eligibility check
    const allowedStatuses: (typeof schema.orderStatusEnum.enumValues)[number][] = [
      'pending_payment',
      'placed',
    ];

    if (!allowedStatuses.includes(order.status)) {
      throw new BadRequestException(
        `Order cannot be cancelled in its current state ('${order.status}'). ${isGrocery(order) ? 'Packing' : 'Food preparation'} or delivery has commenced.`,
      );
    }

    return this.performCancellation(order, dto.reason || 'Cancelled by customer', customerId);
  }

  /**
   * Auto-cancels (and refunds) paid orders the restaurant has not accepted within the timeout.
   * Without this, a customer whose restaurant never responds keeps an active order forever and,
   * because of the one-active-order rule, can never order again.
   */
  async autoCancelUnacceptedOrders(
    timeoutMinutes: number,
    limit = 20,
    scope?: { outletId?: string },
  ): Promise<number> {
    const threshold = new Date(Date.now() - timeoutMinutes * 60_000);
    const stale = await this.db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(
        and(
          eq(schema.orders.status, 'placed'),
          scope?.outletId ? eq(schema.orders.outletId, scope.outletId) : undefined,
          sql`coalesce((
            select max(h.created_at) from ${schema.orderStatusHistory} h
            where h.order_id = ${schema.orders.id} and h.new_status = 'placed'
          ), ${schema.orders.placedAt}) <= ${threshold}`,
        ),
      )
      .limit(limit);

    let cancelled = 0;
    for (const { id } of stale) {
      const order = await this.db.query.orders.findFirst({ where: eq(schema.orders.id, id) });
      if (!order || order.status !== 'placed') continue;
      try {
        await this.performCancellation(
          order,
          `${isGrocery(order) ? 'Shop' : 'Restaurant'} did not accept the order within ${timeoutMinutes} minutes`,
          null,
        );
        cancelled += 1;
        this.logger.warn(`Auto-cancelled unaccepted order ${order.orderNumber} after ${timeoutMinutes} minutes.`);
      } catch (err: any) {
        // ConflictException: the restaurant accepted it at the same moment. Nothing to do.
        if (!(err instanceof ConflictException)) {
          this.logger.error(`Auto-cancel failed for order ${order.orderNumber}: ${err?.message || err}`);
        }
      }
    }
    return cancelled;
  }

  private async performCancellation(
    order: typeof schema.orders.$inferSelect,
    reason: string,
    actorUserId: string | null,
  ) {
    const orderId = order.id;
    const result = await this.db.transaction(async (tx) => {
      // Customer row first, then order, delivery, rider: the same order as payment capture and
      // checkout. Updating the order first would deadlock with a payment being captured, because
      // the status-history insert below needs a (foreign key) lock on this same customer row.
      await tx
        .select({ id: schema.users.id })
        .from(schema.users)
        .where(eq(schema.users.id, order.customerId))
        .for('update');

      const [cancelledOrder] = await tx
        .update(schema.orders)
        .set({
          status: 'cancelled',
          cancellationReason: reason,
          cancelledAt: new Date(),
          updatedAt: new Date(),
        })
        .where(and(eq(schema.orders.id, order.id), eq(schema.orders.status, order.status)))
        .returning();

      if (!cancelledOrder) {
        throw new ConflictException('Concurrent order state update detected. Please try again.');
      }

      await tx.insert(schema.orderStatusHistory).values({
        orderId: order.id,
        previousStatus: order.status,
        newStatus: 'cancelled',
        changedByUserId: actorUserId,
        reason,
      });

      // Cleanup associated delivery and release rider capacity slot if assigned/accepted
      const deliveryCleanup = await this.riderOffersService.cleanupDeliveryForCancelledOrder(
        order.id,
        actorUserId,
        reason,
        tx,
      );

      return {
        id: cancelledOrder.id,
        orderNumber: cancelledOrder.orderNumber,
        status: cancelledOrder.status,
        cancellationReason: cancelledOrder.cancellationReason,
        cancelledAt: cancelledOrder.cancelledAt,
        wasPaid: order.status === 'placed',
        customerId: order.customerId,
        outletId: order.outletId,
        wasActorCustomer: actorUserId === order.customerId,
        releasedRiderId: deliveryCleanup?.releasedRiderId,
        deliveryId: deliveryCleanup?.deliveryId,
      };
    });

    // Broadcast delivery.cancelled WebSocket event
    try {
      this.trackingPublisher.publishDeliveryCancelled({
        orderId,
        reason: result.cancellationReason,
        cancelledAt: result.cancelledAt ? result.cancelledAt.toISOString() : new Date().toISOString(),
      });
    } catch (wsErr: any) {
      this.logger.warn(`Failed to broadcast cancelled event for order ${orderId}: ${wsErr?.message || wsErr}`);
    }

    // If order was in 'placed' status (paid), trigger automated refund
    if (result.wasPaid) {
      try {
        await this.paymentsService.initiateOrderRefund(
          orderId,
          result.cancellationReason || 'Customer requested order cancellation',
          actorUserId ?? undefined,
        );
      } catch (refundErr: any) {
        const msg = refundErr instanceof Error ? refundErr.message : String(refundErr);
        this.logger.error(
          `Failed to automatically trigger refund for cancelled order ${orderId}: ${msg}`,
        );
      }
    }

    // Post-commit Push Notifications (Never block/roll back cancellation)
    if (this.notificationService) {
      if (result.wasPaid && result.outletId && this.notificationService.notifyOutletStaff) {
        this.notificationService
          .notifyOutletStaff({
            outletId: result.outletId,
            orderId: result.id,
            type: 'order_cancelled',
            title: 'Order Cancelled',
            body: `Order ${result.orderNumber} was cancelled.`,
            data: {
              orderNumber: result.orderNumber,
              reason: result.cancellationReason,
            },
          })
          .catch(() => {});
      }

      if (!result.wasActorCustomer && result.customerId && this.notificationService.notifyCustomer) {
        this.notificationService
          .notifyCustomer({
            userId: result.customerId,
            appRole: 'customer',
            orderId: result.id,
            type: 'order_cancelled',
            title: 'Order Cancelled',
            body: `Order ${result.orderNumber} was cancelled: ${result.cancellationReason || 'Order unavailable'}`,
            data: {
              orderNumber: result.orderNumber,
              reason: result.cancellationReason,
            },
          })
          .catch(() => {});
      }

      if (result.releasedRiderId && result.deliveryId && this.notificationService.notifyRider) {
        this.notificationService
          .notifyRider({
            riderId: result.releasedRiderId,
            orderId: result.id,
            deliveryId: result.deliveryId,
            type: 'offer_cancelled',
            title: 'Delivery Cancelled',
            body: `Order ${result.orderNumber} was cancelled and removed from your active queue.`,
            data: {
              orderNumber: result.orderNumber,
            },
          })
          .catch(() => {});
      }
    }

    return {
      id: result.id,
      orderNumber: result.orderNumber,
      status: result.status,
      cancellationReason: result.cancellationReason,
      cancelledAt: result.cancelledAt,
    };
  }

  /**
   * Retrieves the currently active fulfillment order for the customer in one section, if any.
   * Active fulfillment orders are in status 'placed', 'confirmed', 'preparing', 'ready_for_pickup', or 'out_for_delivery'.
   */
  async getActiveCustomerOrder(customerId: string, vertical: Vertical = DEFAULT_VERTICAL) {
    const activeOrder = await this.db.query.orders.findFirst({
      where: and(
        eq(schema.orders.customerId, customerId),
        eq(schema.orders.vertical, vertical),
        inArray(schema.orders.status, [...schema.ACTIVE_FULFILLMENT_ORDER_STATUSES]),
      ),
      orderBy: [desc(schema.orders.createdAt)],
      with: {
        outlet: {
          with: {
            restaurant: true,
          },
        },
        items: true,
      },
    });

    if (!activeOrder) {
      return {
        hasActiveOrder: false,
        activeOrder: null,
      };
    }

    return {
      hasActiveOrder: true,
      activeOrder: {
        id: activeOrder.id,
        vertical: activeOrder.vertical,
        orderNumber: activeOrder.orderNumber,
        status: activeOrder.status,
        placedAt: activeOrder.placedAt,
        totalPayable: activeOrder.totalPayable,
        itemTotal: activeOrder.itemTotal,
        deliveryFee: activeOrder.deliveryFee,
        restaurantName: activeOrder.outlet?.restaurant?.name || 'Restaurant',
        outletName: activeOrder.outlet?.name || 'Outlet',
        itemCount: activeOrder.items?.length || 0,
      },
    };
  }
}
