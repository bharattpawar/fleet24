import {
  BadRequestException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  forwardRef,
} from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { DeliveryEta, estimateGroceryEta, TravelLeg } from '../common/utils/delivery-eta';
import { calculateDistanceKm } from '../common/utils/geo';
import { computeTaxes } from '../common/utils/taxes';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import type { FinancialSettingsPayload } from '../database/schema/financial-settings';
import { loadActiveCategories } from '../grocery/active-categories';
import { unitLabel } from '../grocery/grocery-product.mapper';
import { RiderAssignmentService } from '../riders/rider-assignment.service';
import { RoutingService } from '../routing/routing.service';
import { ServiceZonesService } from '../service-zones/service-zones.service';
import { isUsableLocation } from '../users/address-location.util';
import { withCartLock } from './cart-lock';
import { GeoPoint, resolveDeliveryDistance } from './delivery-distance';
import { countPriorEligibleOrders } from './delivery-quota';

/** Every query here goes through this, so the food cart is never read or changed. */
const groceryCartOf = (customerId: string) =>
  and(
    eq(schema.customerCarts.customerId, customerId),
    eq(schema.customerCarts.vertical, 'grocery'),
  );

const toMoney = (value: number) => Math.round(value * 100) / 100;

/** order_items.item_name length. */
const MAX_ITEM_NAME = 100;

export interface GroceryCartItemView {
  productId: string;
  name: string;
  unitLabel: string;
  imageUrl: string | null;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  isAvailable: boolean;
}

export interface GroceryCartView {
  items: GroceryCartItemView[];
  itemCount: number;
  itemTotal: number;
  deliveryFee: number | null;
  totalPayable: number;
  eta: DeliveryEta | null;
}

/** Where the delivery distance is measured from; stored on the order next to the locked fee. */
export interface GroceryFeeReference extends GeoPoint {
  type: 'kirana_shop' | 'grocery_outlet';
  id: string;
}

const emptyCart = (): GroceryCartView => ({
  items: [],
  itemCount: 0,
  itemTotal: 0,
  deliveryFee: null,
  totalPayable: 0,
  eta: null,
});

@Injectable()
export class GroceryCartService {
  private readonly logger = new Logger(GroceryCartService.name);

  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
    @Inject(FinancialSettingsService)
    private readonly financialSettingsService: FinancialSettingsService,
    private readonly routingService: RoutingService,
    @Optional()
    private readonly serviceZones?: ServiceZonesService,
    @Optional()
    @Inject(forwardRef(() => RiderAssignmentService))
    private readonly riderAssignment?: RiderAssignmentService,
  ) {}

  /**
   * The grocery cart at current catalogue prices. With a saved address it also has the delivery
   * fee that checkout would charge for that address now, and a live ETA; without one both are null.
   */
  async getCart(customerId: string, addressId?: string): Promise<GroceryCartView> {
    const items = await this.loadItems(customerId, this.db);
    if (items.length === 0) return emptyCart();

    const itemTotal = toMoney(items.reduce((sum, item) => sum + item.totalPrice, 0));
    const quote = addressId ? await this.quoteDelivery(customerId, addressId) : null;
    return {
      items,
      itemCount: items.reduce((sum, item) => sum + item.quantity, 0),
      itemTotal,
      deliveryFee: quote ? quote.deliveryFee : null,
      totalPayable: toMoney(itemTotal + (quote ? quote.deliveryFee + quote.taxAmount : 0)),
      eta: quote ? quote.eta : null,
    };
  }

  /** Sets the exact quantity (0 removes), so a retried request never adds twice. */
  async setItem(customerId: string, productId: string, quantity: number, addressId?: string) {
    await withCartLock(this.db, customerId, async (tx) => {
      const cart = await tx.query.customerCarts.findFirst({ where: groceryCartOf(customerId) });

      if (quantity === 0) {
        if (!cart) return;
        await tx
          .delete(schema.cartItems)
          .where(
            and(eq(schema.cartItems.cartId, cart.id), eq(schema.cartItems.productId, productId)),
          );
        const remaining = await tx.query.cartItems.findFirst({
          where: eq(schema.cartItems.cartId, cart.id),
        });
        if (!remaining)
          await tx.delete(schema.customerCarts).where(eq(schema.customerCarts.id, cart.id));
        return;
      }

      const product = await tx.query.products.findFirst({
        where: eq(schema.products.id, productId),
      });
      if (!product) throw new NotFoundException('Product not found.');
      const categories = await loadActiveCategories(tx);
      if (!product.isActive || !categories.some((category) => category.id === product.categoryId)) {
        throw new BadRequestException(`'${product.name}' is currently unavailable.`);
      }

      const outlet = await this.findOutlet(null, tx);
      if (!outlet) throw new BadRequestException('Grocery is not taking orders right now.');

      let cartId: string | undefined = cart?.id;
      if (!cartId) {
        const [created] = await tx
          .insert(schema.customerCarts)
          .values({ customerId, vertical: 'grocery', outletId: outlet.id })
          .returning({ id: schema.customerCarts.id });
        cartId = created.id as string;
      }
      await tx
        .insert(schema.cartItems)
        .values({ cartId, productId, quantity })
        .onConflictDoUpdate({
          target: [schema.cartItems.cartId, schema.cartItems.productId],
          set: { quantity, updatedAt: new Date() },
        });
    });
    return this.getCart(customerId, addressId);
  }

  async clearCart(customerId: string): Promise<GroceryCartView> {
    await withCartLock(this.db, customerId, (tx) =>
      tx.delete(schema.customerCarts).where(groceryCartOf(customerId)),
    );
    return emptyCart();
  }

  /** The cart in the shape the shared checkout works with. */
  async getCheckoutCart(customerId: string, client: any = this.db) {
    const items = await this.loadItems(customerId, client);
    return {
      // The order's outlet is chosen from the delivery address, not from the cart.
      outletId: null,
      isOutletOperational: (await this.findOutlet(null, client)) !== null,
      items: items.map((item) => ({ ...item, name: snapshotName(item) })),
      itemTotal: toMoney(items.reduce((sum, item) => sum + item.totalPrice, 0)),
      promo: null,
    };
  }

  /** The operational grocery outlet nearest to the point (or the oldest one without a point). */
  async findOutlet(point: GeoPoint | null, client: any = this.db) {
    const rows: { outlet: typeof schema.restaurantOutlets.$inferSelect }[] = await client
      .select({ outlet: schema.restaurantOutlets })
      .from(schema.restaurantOutlets)
      .innerJoin(
        schema.restaurants,
        eq(schema.restaurants.id, schema.restaurantOutlets.restaurantId),
      )
      .where(
        and(
          eq(schema.restaurantOutlets.vertical, 'grocery'),
          eq(schema.restaurantOutlets.isActive, true),
          eq(schema.restaurantOutlets.isAcceptingOrders, true),
          eq(schema.restaurants.isActive, true),
        ),
      )
      .orderBy(asc(schema.restaurantOutlets.createdAt), asc(schema.restaurantOutlets.id));
    const outlets = rows.map((row) => row.outlet);
    return (point ? nearest(outlets, point) : outlets[0]) ?? null;
  }

  /**
   * PROPOSAL, not an owner decision: the shop is unknown until a rider buys the items, so the
   * distance is measured from the active kirana shop nearest to the customer, else from the
   * grocery outlet. Change the rule here only; the cart fee and checkout both use it.
   */
  async feeReference(
    destination: GeoPoint,
    outlet: { id: string; latitude: string; longitude: string },
  ): Promise<GroceryFeeReference> {
    const shops = await this.db.query.kiranaShops.findMany({
      where: eq(schema.kiranaShops.isActive, true),
    });
    const shop = nearest(shops, destination);
    const origin = shop ?? outlet;
    return {
      type: shop ? 'kirana_shop' : 'grocery_outlet',
      id: origin.id,
      latitude: Number(origin.latitude),
      longitude: Number(origin.longitude),
    };
  }

  /**
   * Catalogue prices already include GST (the customer pays exactly the price shown), so only the
   * delivery fee is taxed, at the same admin rate as food.
   */
  taxFor(deliveryFee: number, settings: FinancialSettingsPayload): number {
    return computeTaxes({ itemTotal: 0, deliveryFee, settings }).taxAmount;
  }

  /** null when no fee can be worked out; checkout then explains why it refuses the address. */
  private async quoteDelivery(customerId: string, addressId: string) {
    const address = await this.db.query.customerAddresses.findFirst({
      where: and(
        eq(schema.customerAddresses.id, addressId),
        eq(schema.customerAddresses.userId, customerId),
      ),
    });
    if (!address) throw new NotFoundException('Delivery address not found.');
    if (!isUsableLocation(address.latitude, address.longitude)) return null;
    if (
      this.serviceZones &&
      !(await this.serviceZones.isServiceable(address.latitude, address.longitude))
    ) {
      return null;
    }

    const destination = {
      latitude: Number(address.latitude),
      longitude: Number(address.longitude),
    };
    const outlet = await this.findOutlet(destination);
    if (!outlet) return null;

    const { settings } = await this.financialSettingsService.getActiveSettings();
    const reference = await this.feeReference(destination, outlet);
    const distance = await resolveDeliveryDistance({
      routing: this.routingService,
      origin: { latitude: reference.latitude, longitude: reference.longitude },
      destination,
      maxRoadDistanceMeters: settings.deliveryServiceability?.maxRoadDistanceMeters ?? 3000,
      logger: this.logger,
      label: `grocery cart ${reference.type} ${reference.id} -> address ${address.id}`,
    });
    if (!distance.deliverable) return null;

    const { deliveryFee } = this.financialSettingsService.calculateCustomerDeliveryFee({
      settings,
      priorEligibleOrdersCount: await countPriorEligibleOrders(
        this.db,
        customerId,
        settings.customerDeliveryFee,
      ),
      distanceKm: distance.distanceMeters / 1000,
    });
    return {
      deliveryFee,
      taxAmount: this.taxFor(deliveryFee, settings),
      eta: await this.estimateEta(
        reference,
        {
          travelSeconds: distance.durationSeconds,
          straightLineMeters:
            this.routingService.getStraightLineDistanceKm(reference, destination) * 1000,
        },
        settings.deliveryServiceability?.groceryShoppingMinutes,
      ),
    };
  }

  /**
   * Rider to shop + shopping + shop to customer. Before dispatch, the rider is the one dispatch
   * would pick for that shop now. null without a real shop (the outlet is only a fee reference)
   * or without such a rider: a missing time is never made up.
   */
  private async estimateEta(
    shop: GroceryFeeReference,
    shopToCustomer: TravelLeg,
    shoppingMinutes?: number,
  ): Promise<DeliveryEta | null> {
    if (shop.type !== 'kirana_shop' || !this.riderAssignment) return null;
    const { bestCandidate: rider } = await this.riderAssignment.findBestCandidateRider(
      shop.latitude,
      shop.longitude,
    );
    if (!rider) return null;

    const riderToShop = await this.routeLeg(
      { latitude: rider.latitude, longitude: rider.longitude },
      { latitude: shop.latitude, longitude: shop.longitude },
    );
    return estimateGroceryEta({ riderToShop, shopToCustomer, shoppingMinutes });
  }

  /** null when there is no road between the points. Routing outages fall back to distance, as for food. */
  private async routeLeg(origin: GeoPoint, destination: GeoPoint): Promise<TravelLeg | null> {
    const straightLineMeters =
      this.routingService.getStraightLineDistanceKm(origin, destination) * 1000;
    try {
      const route = await this.routingService.getRoute({ origin, destination });
      if (route.status === 'ZERO_RESULTS' || route.status === 'OUT_OF_BOUNDS') return null;
      return {
        travelSeconds: route.status === 'OK' ? route.durationSeconds : null,
        straightLineMeters,
      };
    } catch {
      return { straightLineMeters };
    }
  }

  private async loadItems(customerId: string, client: any): Promise<GroceryCartItemView[]> {
    const rows: { quantity: number; product: typeof schema.products.$inferSelect }[] = await client
      .select({ quantity: schema.cartItems.quantity, product: schema.products })
      .from(schema.cartItems)
      .innerJoin(schema.customerCarts, eq(schema.customerCarts.id, schema.cartItems.cartId))
      .innerJoin(schema.products, eq(schema.products.id, schema.cartItems.productId))
      .where(groceryCartOf(customerId))
      // Order added, so lines do not jump around when a quantity changes.
      .orderBy(asc(schema.cartItems.createdAt), asc(schema.cartItems.id));
    if (rows.length === 0) return [];

    const visible = new Set((await loadActiveCategories(client)).map((category) => category.id));
    return rows.map(({ quantity, product }) => {
      const unitPrice = Number(product.sellingPrice);
      return {
        productId: product.id,
        name: product.name,
        unitLabel: unitLabel(product),
        imageUrl: product.imageUrls[0] ?? null,
        quantity,
        unitPrice,
        totalPrice: toMoney(unitPrice * quantity),
        isAvailable: product.isActive && visible.has(product.categoryId),
      };
    });
  }
}

/** "Onion (1 kg)": orders have no pack-size column, and the rider must know which pack to buy. */
function snapshotName(item: { name: string; unitLabel: string }): string {
  const suffix = ` (${item.unitLabel})`;
  return item.name.slice(0, MAX_ITEM_NAME - suffix.length) + suffix;
}

function nearest<T extends { latitude: string; longitude: string }>(
  places: T[],
  point: GeoPoint,
): T | null {
  let best: { place: T; km: number } | null = null;
  for (const place of places) {
    const km = calculateDistanceKm(
      place.latitude,
      place.longitude,
      point.latitude,
      point.longitude,
    );
    if (!best || km < best.km) best = { place, km };
  }
  return best?.place ?? null;
}
