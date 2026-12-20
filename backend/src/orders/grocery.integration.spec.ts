import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { calculateDistanceKm } from '../common/utils/geo';
import * as schema from '../database/schema';
import type { FinancialSettingsPayload } from '../database/schema/financial-settings';
import { GroceryCatalogService } from '../grocery/grocery-catalog.service';
import { PaymentsService } from '../payments/payments.service';
import { RiderAssignmentService } from '../riders/rider-assignment.service';
import { CartService } from './cart.service';
import { GroceryCartService } from './grocery-cart.service';
import { OrdersService } from './orders.service';

/**
 * Grocery catalogue, cart and checkout against a REAL Postgres, next to an unchanged food checkout.
 * Run ONLY against an isolated, migrated test database (it creates and removes its own rows):
 *   DATABASE_URL=postgresql://postgres@localhost:5433/fleet24_test NODE_ENV=test \
 *     npx jest src/orders/grocery.integration.spec.ts
 */
describe('Grocery catalogue, cart and checkout (database)', () => {
  const HOME = { latitude: 28.46, longitude: 77.5 };
  const OUTLET = { latitude: '28.4700000', longitude: '77.5000000' };
  const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`;

  /** ₹20 + ₹10/km with no free orders, so the fee really depends on distance. */
  const settings: FinancialSettingsPayload = {
    ...FinancialSettingsService.DEFAULT_SETTINGS,
    customerDeliveryFee: {
      freeOrderThresholdCount: 0,
      baseDeliveryFeeAfterFree: 20,
      additionalPerKmFee: 10,
      cancelledOrdersConsumeFreeQuota: false,
    },
    deliveryServiceability: { maxRoadDistanceMeters: 3000 },
    taxes: { foodGstPercent: 5, deliveryFeeGstPercent: 0 },
  };
  /** Road distance = straight line, so expected fees can be worked out in the test. */
  const routing = {
    isAvailable: () => true,
    getStraightLineDistanceKm: (a: any, b: any) =>
      calculateDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude),
    getRoute: jest.fn(async ({ origin, destination }: any) => ({
      distanceMeters: Math.round(
        calculateDistanceKm(
          origin.latitude,
          origin.longitude,
          destination.latitude,
          destination.longitude,
        ) * 1000,
      ),
      durationSeconds: 300,
      provider: 'google',
      status: 'OK',
    })),
  };
  const feeFrom = (point: { latitude: string; longitude: string }) =>
    Math.round(
      (20 +
        (Math.round(
          calculateDistanceKm(point.latitude, point.longitude, HOME.latitude, HOME.longitude) *
            1000,
        ) /
          1000) *
          10) *
        100,
    ) / 100;

  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let catalog: GroceryCatalogService;
  let foodCart: CartService;
  let groceryCart: GroceryCartService;
  let orders: OrdersService;
  let payments: PaymentsService;

  let customerId: string;
  let addressId: string;
  let farAddressId: string;
  const restaurantIds: string[] = [];
  let foodOutletId: string;
  let groceryOutletId: string;
  let menuItemId: string;
  const categoryIds: Record<'root' | 'child' | 'hidden' | 'hiddenChild', string> = {} as any;
  const productIds: Record<'onion' | 'milk' | 'inactive' | 'hidden', string> = {} as any;
  const shopIds: string[] = [];

  const insertOne = async (table: any, values: any): Promise<any> =>
    ((await db.insert(table).values(values).returning()) as any[])[0];

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });

    const finance = new FinancialSettingsService(db as any);
    jest.spyOn(finance, 'getActiveSettings').mockResolvedValue({
      versionId: 'test',
      versionNumber: 1,
      settings,
      effectiveFrom: null,
      publishedAt: null,
    });
    catalog = new GroceryCatalogService(db as any);
    foodCart = new CartService(db as any, finance, routing as any);
    groceryCart = new GroceryCartService(
      db as any,
      finance,
      routing as any,
      undefined,
      new RiderAssignmentService(db as any, {} as any, {} as any, undefined, finance),
    );
    payments = new PaymentsService(
      db as any,
      { get: (key: string, fallback?: unknown) => process.env[key] ?? fallback } as any,
    );
    orders = new OrdersService(
      db as any,
      foodCart,
      { initiateOrderRefund: async () => undefined } as any,
      { publishDeliveryCancelled: () => undefined } as any,
      finance,
      { cleanupDeliveryForCancelledOrder: async () => ({}) } as any,
      routing as any,
      undefined,
      undefined,
      undefined,
      groceryCart,
    );

    customerId = (
      await insertOne(schema.users, { fullName: 'Grocery QA', phone: `+91${tag.slice(-10)}` })
    ).id;
    const address = {
      userId: customerId,
      label: 'Home',
      addressLine1: 'QA House',
      city: 'Greater Noida',
      postalCode: '201310',
    };
    addressId = (
      await insertOne(schema.customerAddresses, {
        ...address,
        latitude: '28.4600000',
        longitude: '77.5000000',
      })
    ).id;
    farAddressId = (
      await insertOne(schema.customerAddresses, {
        ...address,
        label: 'Far',
        latitude: '28.9000000',
        longitude: '77.5000000',
      })
    ).id;

    const outletOf = async (vertical: schema.Vertical) => {
      const restaurant = await insertOne(schema.restaurants, {
        name: `QA ${vertical}`,
        slug: `qa-${vertical}-${tag}`,
        vertical,
      });
      restaurantIds.push(restaurant.id);
      const outlet = await insertOne(schema.restaurantOutlets, {
        restaurantId: restaurant.id,
        name: 'QA Outlet',
        phone: '9876543210',
        address: 'QA',
        vertical,
        ...OUTLET,
      });
      return { restaurantId: restaurant.id, outletId: outlet.id };
    };
    groceryOutletId = (await outletOf('grocery')).outletId;
    const food = await outletOf('restaurant');
    foodOutletId = food.outletId;
    const menuCategory = await insertOne(schema.menuCategories, {
      restaurantId: food.restaurantId,
      name: 'QA',
    });
    menuItemId = (
      await insertOne(schema.menuItems, {
        restaurantId: food.restaurantId,
        categoryId: menuCategory.id,
        name: 'QA Kulcha',
        basePrice: '100.00',
      })
    ).id;

    const category = (key: string, extra = {}) =>
      insertOne(schema.productCategories, {
        name: `QA ${key}`,
        slug: `qa-${key}-${tag}`,
        ...extra,
      });
    categoryIds.root = (await category('root')).id;
    categoryIds.child = (await category('child', { parentId: categoryIds.root })).id;
    categoryIds.hidden = (await category('hidden', { isActive: false })).id;
    categoryIds.hiddenChild = (await category('hidden-child', { parentId: categoryIds.hidden })).id;
    const product = (name: string, categoryId: string, extra = {}) =>
      insertOne(schema.products, {
        name,
        categoryId,
        packSize: '1',
        packUnit: 'kg',
        mrp: '50.00',
        sellingPrice: '39.50',
        gstRate: '5.00',
        ...extra,
      });
    productIds.onion = (await product(`Onion ${tag}`, categoryIds.child)).id;
    productIds.milk = (
      await product(`Milk 100% ${tag}`, categoryIds.root, {
        packSize: '500',
        packUnit: 'ml',
        sellingPrice: '28.00',
        imageUrls: ['media:abc'],
      })
    ).id;
    productIds.inactive = (
      await product(`Inactive ${tag}`, categoryIds.root, { isActive: false })
    ).id;
    productIds.hidden = (await product(`Hidden ${tag}`, categoryIds.hiddenChild)).id;
  });

  const clean = async () => {
    const mine = await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.customerId, customerId));
    const ids = mine.map((order) => order.id);
    if (ids.length) {
      await db.delete(schema.deliveries).where(inArray(schema.deliveries.orderId, ids));
      await db.delete(schema.payments).where(inArray(schema.payments.orderId, ids));
      await db.delete(schema.auditLogs).where(inArray(schema.auditLogs.entityId, ids));
      await db.delete(schema.orders).where(inArray(schema.orders.id, ids));
    }
    await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, customerId));
    if (shopIds.length)
      await db.delete(schema.kiranaShops).where(inArray(schema.kiranaShops.id, shopIds.splice(0)));
    await db
      .update(schema.products)
      .set({ sellingPrice: '39.50', isActive: true })
      .where(eq(schema.products.id, productIds.onion));
  };

  beforeEach(() => {
    process.env.GROCERY_CHECKOUT_ENABLED = 'true';
  });
  afterEach(clean);

  afterAll(async () => {
    delete process.env.GROCERY_CHECKOUT_ENABLED;
    if (!pool) return;
    await db.delete(schema.products).where(inArray(schema.products.id, Object.values(productIds)));
    for (const key of ['child', 'hiddenChild', 'root', 'hidden'] as const) {
      await db
        .delete(schema.productCategories)
        .where(eq(schema.productCategories.id, categoryIds[key]));
    }
    await db.delete(schema.menuItems).where(eq(schema.menuItems.id, menuItemId));
    await db
      .delete(schema.menuCategories)
      .where(inArray(schema.menuCategories.restaurantId, restaurantIds));
    await db
      .delete(schema.restaurantOutlets)
      .where(inArray(schema.restaurantOutlets.id, [foodOutletId, groceryOutletId]));
    await db.delete(schema.restaurants).where(inArray(schema.restaurants.id, restaurantIds));
    await db.delete(schema.users).where(eq(schema.users.id, customerId));
    await pool.end();
  });

  const addFood = () =>
    foodCart.addItem(customerId, { outletId: foodOutletId, menuItemId, quantity: 2 });
  const checkout = (vertical: schema.Vertical, extra = {}) =>
    orders.checkout(customerId, { deliveryAddressId: addressId, ...extra }, vertical);
  const orderRow = async (id: string) =>
    (await db.query.orders.findFirst({ where: eq(schema.orders.id, id), with: { items: true } }))!;
  const addShop = async (latitude: string, extra = {}) => {
    const shop = await insertOne(schema.kiranaShops, {
      name: 'QA shop',
      address: 'QA',
      latitude,
      longitude: '77.5000000',
      ...extra,
    });
    shopIds.push(shop.id);
    return shop;
  };
  const capture = async (orderId: string) => {
    const payment = await db.query.payments.findFirst({
      where: eq(schema.payments.orderId, orderId),
    });
    return payments.finalizeCapturedPayment({
      orderId,
      paymentId: payment!.id,
      providerPaymentId: `pay_${orderId}`,
      source: 'webhook',
    } as any);
  };

  describe('catalogue', () => {
    it('returns the agreed product shape with numbers, and lists subcategory products under the parent', async () => {
      const list = await catalog.listProducts({ category: categoryIds.root });
      expect(list.map((product) => product.id).sort()).toEqual(
        [productIds.onion, productIds.milk].sort(),
      );
      expect(await catalog.getProduct(productIds.milk)).toEqual({
        id: productIds.milk,
        categoryId: categoryIds.root,
        name: `Milk 100% ${tag}`,
        unitLabel: '500 ml',
        price: 28,
        imageUrl: 'media:abc',
        description: null,
        isAvailable: true,
      });
    });

    it('combines category and search, and treats LIKE wildcards as text', async () => {
      const ids = async (query: { category?: string; q?: string }) =>
        (await catalog.listProducts(query)).map((p) => p.id);
      expect(await ids({ q: ` ONION ${tag} ` })).toEqual([productIds.onion]);
      expect(await ids({ category: categoryIds.child, q: `Milk 100% ${tag}` })).toEqual([]);
      expect(await ids({ category: categoryIds.root, q: '100%' })).toEqual([productIds.milk]);
    });

    it('hides inactive products, and products under an inactive parent category', async () => {
      const found = (await catalog.listProducts({ q: tag })).map((product) => product.id);
      expect(found).not.toContain(productIds.inactive);
      expect(found).not.toContain(productIds.hidden);
      await expect(catalog.getProduct(productIds.inactive)).rejects.toThrow(NotFoundException);
      await expect(catalog.getProduct(productIds.hidden)).rejects.toThrow(NotFoundException);
      const home = await catalog.getHome();
      expect(home.categories).toContainEqual({
        id: categoryIds.root,
        name: 'QA root',
        imageUrl: null,
      });
      expect(home.categories.map((category) => category.id)).not.toContain(categoryIds.child);
      expect(
        home.sections.find((section) => section.id === categoryIds.root)?.products,
      ).toHaveLength(2);
      expect(home.sections.map((section) => section.id)).not.toContain(categoryIds.hidden);
    });
  });

  describe('cart', () => {
    it('returns the empty cart shape, not an error', async () => {
      const empty = {
        items: [],
        itemCount: 0,
        itemTotal: 0,
        deliveryFee: null,
        totalPayable: 0,
        eta: null,
      };
      expect(await groceryCart.getCart(customerId)).toEqual(empty);
      expect(await groceryCart.setItem(customerId, productIds.onion, 0)).toEqual(empty);
      expect(await groceryCart.clearCart(customerId)).toEqual(empty);
    });

    it('sets exact quantities, keeps line order, and removes at 0', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 1);
      await groceryCart.setItem(customerId, productIds.milk, 1);
      const cart = await groceryCart.setItem(customerId, productIds.onion, 3);
      expect(cart.items.map((item) => [item.productId, item.quantity, item.totalPrice])).toEqual([
        [productIds.onion, 3, 118.5],
        [productIds.milk, 1, 28],
      ]);
      expect(cart).toMatchObject({
        itemCount: 4,
        itemTotal: 146.5,
        deliveryFee: null,
        totalPayable: 146.5,
        eta: null,
      });
      await groceryCart.setItem(customerId, productIds.milk, 0);
      await groceryCart.setItem(customerId, productIds.onion, 0);
      expect(
        await db
          .select()
          .from(schema.customerCarts)
          .where(eq(schema.customerCarts.customerId, customerId)),
      ).toEqual([]);
    });

    it('survives parallel first adds with one cart and one line each', async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 20 }, (_, i) =>
          groceryCart.setItem(customerId, i % 2 ? productIds.onion : productIds.milk, 2),
        ),
      );
      expect(results.filter((result) => result.status === 'rejected')).toEqual([]);
      expect((await groceryCart.getCart(customerId)).itemCount).toBe(4);
    });

    it('refuses unknown and unavailable products', async () => {
      await expect(groceryCart.setItem(customerId, customerId, 1)).rejects.toThrow(
        NotFoundException,
      );
      await expect(groceryCart.setItem(customerId, productIds.inactive, 1)).rejects.toThrow(
        BadRequestException,
      );
      await expect(groceryCart.setItem(customerId, productIds.hidden, 1)).rejects.toThrow(
        BadRequestException,
      );
    });

    it('never touches the food cart, and the food cart never touches it', async () => {
      await addFood();
      await groceryCart.setItem(customerId, productIds.onion, 2);
      expect((await foodCart.getCart(customerId))?.items.map((item) => item.menuItemId)).toEqual([
        menuItemId,
      ]);
      await groceryCart.clearCart(customerId);
      expect((await foodCart.getCart(customerId))?.itemCount).toBe(2);

      await groceryCart.setItem(customerId, productIds.onion, 2);
      await foodCart.clearCart(customerId);
      expect((await groceryCart.getCart(customerId)).itemCount).toBe(2);
    });
  });

  describe('delivery fee', () => {
    beforeEach(() => groceryCart.setItem(customerId, productIds.onion, 2));

    it('measures from the outlet when there is no active kirana shop', async () => {
      await addShop('28.4610000', { isActive: false });
      const fee = feeFrom(OUTLET);
      expect(fee).toBeGreaterThan(30);
      expect(await groceryCart.getCart(customerId, addressId)).toMatchObject({
        itemTotal: 79,
        deliveryFee: fee,
        totalPayable: 79 + fee,
      });
    });

    it('measures from the nearest active kirana shop when there is one', async () => {
      await addShop('28.4780000');
      const near = await addShop('28.4640000');
      const cart = await groceryCart.getCart(customerId, addressId);
      expect(cart.deliveryFee).toBe(feeFrom(near));
      expect(cart.deliveryFee).toBeLessThan(feeFrom(OUTLET));
    });

    it('is null for an address we cannot deliver to, and 404 for an address that is not theirs', async () => {
      expect(await groceryCart.getCart(customerId, farAddressId)).toMatchObject({
        deliveryFee: null,
        totalPayable: 79,
      });
      await expect(groceryCart.getCart(customerId, customerId)).rejects.toThrow(NotFoundException);
    });
  });

  describe('eta', () => {
    let riderUserId: string;
    let riderId: string;
    const etaOf = async (address?: string) => (await groceryCart.getCart(customerId, address)).eta;

    beforeEach(async () => {
      await groceryCart.setItem(customerId, productIds.onion, 1);
      riderUserId = (await insertOne(schema.users, { fullName: 'Grocery QA rider' })).id;
      riderId = (
        await insertOne(schema.riders, {
          userId: riderUserId,
          fullName: 'Grocery QA rider',
          verificationStatus: 'approved',
          availabilityStatus: 'available',
        })
      ).id;
      await insertOne(schema.riderLocations, {
        riderId,
        latitude: '28.4650000',
        longitude: '77.5000000',
      });
    });
    afterEach(async () => {
      delete (settings.deliveryServiceability as any).groceryShoppingMinutes;
      await db.delete(schema.riders).where(eq(schema.riders.id, riderId));
      await db.delete(schema.users).where(eq(schema.users.id, riderUserId));
    });

    it('is rider to shop + 10 minutes shopping + shop to customer', async () => {
      const shop = await addShop('28.4640000');
      routing.getRoute.mockClear();
      // Both trips take 5 minutes in the routing stub.
      expect(await etaOf(addressId)).toEqual({ minMinutes: 20, maxMinutes: 25, source: 'route' });
      expect(routing.getRoute).toHaveBeenCalledWith({
        origin: { latitude: 28.465, longitude: 77.5 },
        destination: { latitude: Number(shop.latitude), longitude: 77.5 },
      });
    });

    it('uses the admin shopping time', async () => {
      await addShop('28.4640000');
      (settings.deliveryServiceability as any).groceryShoppingMinutes = 15;
      expect((await etaOf(addressId))?.minMinutes).toBe(25);
    });

    it('is null without an address, or with an address we cannot deliver to', async () => {
      await addShop('28.4640000');
      expect(await etaOf()).toBeNull();
      expect(await etaOf(farAddressId)).toBeNull();
    });

    it('is null without an active kirana shop, while the outlet still gives a fee', async () => {
      await addShop('28.4640000', { isActive: false });
      expect(await groceryCart.getCart(customerId, addressId)).toMatchObject({
        eta: null,
        deliveryFee: feeFrom(OUTLET),
      });
    });

    it('is null without an available rider who has a recent location', async () => {
      await addShop('28.4640000');
      await db
        .update(schema.riders)
        .set({ availabilityStatus: 'offline' })
        .where(eq(schema.riders.id, riderId));
      expect(await etaOf(addressId)).toBeNull();

      await db
        .update(schema.riders)
        .set({ availabilityStatus: 'available' })
        .where(eq(schema.riders.id, riderId));
      await db
        .update(schema.riderLocations)
        .set({ updatedAt: new Date(Date.now() - 60 * 60_000) })
        .where(eq(schema.riderLocations.riderId, riderId));
      expect(await groceryCart.getCart(customerId, addressId)).toMatchObject({
        eta: null,
        deliveryFee: expect.any(Number),
      });
    });
  });

  describe('checkout', () => {
    it('is off unless the flag is exactly true, and changes nothing', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 2);
      for (const flag of [undefined, 'false', '1']) {
        if (flag === undefined) delete process.env.GROCERY_CHECKOUT_ENABLED;
        else process.env.GROCERY_CHECKOUT_ENABLED = flag;
        await expect(checkout('grocery')).rejects.toThrow(ServiceUnavailableException);
      }
      expect((await groceryCart.getCart(customerId)).itemCount).toBe(2);
    });

    it('also stops payment for an order placed before the flag was switched off', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 1);
      const order = await checkout('grocery');
      process.env.GROCERY_CHECKOUT_ENABLED = 'false';
      await expect(payments.createPaymentSession(customerId, order.id)).rejects.toThrow(
        'Grocery ordering is not available yet.',
      );
    });

    it('charges exactly what the cart showed, snapshots the lines, and clears only the grocery cart', async () => {
      await addFood();
      await groceryCart.setItem(customerId, productIds.onion, 2);
      const shown = await groceryCart.getCart(customerId, addressId);
      const placed = await checkout('grocery');
      const order = await orderRow(placed.id);

      expect(order).toMatchObject({
        vertical: 'grocery',
        outletId: groceryOutletId,
        status: 'pending_payment',
        itemTotal: '79.00',
        taxAmount: '0.00',
      });
      expect(Number(order.totalPayable)).toBe(shown.totalPayable);
      expect(order.items).toHaveLength(1);
      expect(order.items[0]).toMatchObject({
        productId: productIds.onion,
        menuItemId: null,
        itemName: `Onion ${tag} (1 kg)`,
        quantity: 2,
      });
      expect(Number(order.items[0].unitPrice)).toBe(39.5);
      expect(order.deliveryAddressSnapshot).toMatchObject({
        deliveryEta: null,
        feeReference: { type: 'grocery_outlet', id: groceryOutletId },
      });
      expect((await groceryCart.getCart(customerId)).itemCount).toBe(0);
      expect((await foodCart.getCart(customerId))?.itemCount).toBe(2);
    });

    it('keeps the price and delivery fee locked when prices and shops change later', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 2);
      const placed = await checkout('grocery');
      await addShop('28.4601000');
      await db
        .update(schema.products)
        .set({ sellingPrice: '10.00' })
        .where(eq(schema.products.id, productIds.onion));
      const order = await orderRow(placed.id);
      expect(Number(order.deliveryFee)).toBe(feeFrom(OUTLET));
      expect(Number(order.items[0].unitPrice)).toBe(39.5);
    });

    it('refuses an unavailable product and an address out of reach', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 1);
      await expect(checkout('grocery', { deliveryAddressId: farAddressId })).rejects.toThrow(
        'We do not deliver groceries',
      );
      await db
        .update(schema.products)
        .set({ isActive: false })
        .where(eq(schema.products.id, productIds.onion));
      expect((await groceryCart.getCart(customerId)).items[0].isAvailable).toBe(false);
      await expect(checkout('grocery')).rejects.toThrow('currently unavailable');
    });

    it('replays an idempotency key, but never across food and grocery', async () => {
      await addFood();
      await groceryCart.setItem(customerId, productIds.onion, 1);
      const key = { idempotencyKey: `qa-${tag}` };
      const first = await checkout('grocery', key);
      expect((await checkout('grocery', key)).id).toBe(first.id);
      await expect(checkout('restaurant', key)).rejects.toThrow(ConflictException);
    });

    it('leaves food checkout unchanged: GST on top, outlet distance, ETA, menu item lines', async () => {
      await addShop('28.4601000'); // must not affect food
      await groceryCart.setItem(customerId, productIds.onion, 1);
      await addFood();
      const order = await orderRow(
        (await orders.checkout(customerId, { deliveryAddressId: addressId })).id,
      );
      const fee = feeFrom(OUTLET);
      expect(order).toMatchObject({
        vertical: 'restaurant',
        outletId: foodOutletId,
        itemTotal: '200.00',
        deliveryFee: fee.toFixed(2),
        taxAmount: '10.00',
        totalPayable: (210 + fee).toFixed(2),
      });
      expect(order.items[0]).toMatchObject({ menuItemId, productId: null, itemName: 'QA Kulcha' });
      expect(order.deliveryAddressSnapshot).toMatchObject({
        deliveryEta: { minMinutes: 15, source: 'route' },
      });
      expect(order.deliveryAddressSnapshot).not.toHaveProperty('feeReference');
      expect((await groceryCart.getCart(customerId)).itemCount).toBe(1);
    });
  });

  describe('one active order per vertical', () => {
    it('allows one food and one grocery order together, and blocks a second of each', async () => {
      for (const vertical of ['restaurant', 'grocery'] as const) {
        const fill = () =>
          vertical === 'grocery' ? groceryCart.setItem(customerId, productIds.onion, 1) : addFood();
        await fill();
        const order = await checkout(vertical);
        expect(await capture(order.id)).toMatchObject({
          orderStatus: vertical === 'grocery' ? 'confirmed' : 'placed',
          isConflict: false,
        });
        await fill();
        await expect(checkout(vertical)).rejects.toMatchObject({
          response: { code: 'ACTIVE_ORDER_IN_PROGRESS' },
        });
      }
      const active = await db
        .select()
        .from(schema.orders)
        .where(
          and(
            eq(schema.orders.customerId, customerId),
            inArray(schema.orders.status, ['placed', 'confirmed']),
          ),
        );
      expect(active.map((order) => order.vertical).sort()).toEqual(['grocery', 'restaurant']);
    });

    it('turns a second paid grocery order into a payment conflict', async () => {
      const ids: string[] = [];
      for (let i = 0; i < 2; i++) {
        await groceryCart.setItem(customerId, productIds.onion, 1);
        ids.push((await checkout('grocery')).id);
      }
      expect(await capture(ids[0])).toMatchObject({ orderStatus: 'confirmed' });
      await expect(payments.createPaymentSession(customerId, ids[1])).rejects.toMatchObject({
        response: { code: 'ACTIVE_ORDER_IN_PROGRESS' },
      });
      expect(await capture(ids[1])).toMatchObject({
        orderStatus: 'payment_conflict',
        isConflict: true,
      });
    });

    it('never auto-cancels a grocery order for lack of restaurant acceptance, but still does for food', async () => {
      await groceryCart.setItem(customerId, productIds.onion, 1);
      const grocery = await checkout('grocery');
      await addFood();
      const food = await checkout('restaurant');
      await capture(grocery.id);
      await capture(food.id);
      const longAgo = new Date(Date.now() - 60 * 60_000);
      await db
        .update(schema.orderStatusHistory)
        .set({ createdAt: longAgo })
        .where(inArray(schema.orderStatusHistory.orderId, [grocery.id, food.id]));

      expect(await orders.autoCancelUnacceptedOrders(10, 20, { outletId: groceryOutletId })).toBe(
        0,
      );
      expect(await orders.autoCancelUnacceptedOrders(10, 20, { outletId: foodOutletId })).toBe(1);
      expect((await orderRow(grocery.id)).status).toBe('confirmed');
      expect((await orderRow(food.id)).status).toBe('cancelled');
    });
  });
});
