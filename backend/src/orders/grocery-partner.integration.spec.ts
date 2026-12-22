import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { AdminManagementService } from '../admin/admin-management.service';
import { AdminOperationsService } from '../admin/admin-operations.service';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { calculateDistanceKm } from '../common/utils/geo';
import * as schema from '../database/schema';
import { PaymentsService } from '../payments/payments.service';
import { CustomerHomeController } from '../restaurants/customer-home.controller';
import { MenusService } from '../restaurants/menus.service';
import { OutletAuthorizationService } from '../restaurants/outlet-auth.service';
import { RestaurantsService } from '../restaurants/restaurants.service';
import { OfferExpirationWorker } from '../riders/offer-expiration.worker';
import { RiderAssignmentService } from '../riders/rider-assignment.service';
import { CartService } from './cart.service';
import { RestaurantUpdatableStatus } from './dto/restaurant-order.dto';
import { OrdersService } from './orders.service';
import { RestaurantOrdersService } from './restaurant-orders.service';

/**
 * A partner grocery shop next to a restaurant, against a REAL Postgres: discovery, carts, checkout,
 * active orders, shop order flow and dispatch. Every food expectation is made without a section,
 * the way installed apps call the API.
 * Writes data, so it refuses to run against anything but localhost.
 */
describe('Partner grocery shop (database)', () => {
  const HOME = { latitude: '28.4600000', longitude: '77.5000000' };
  const OUTLET = { latitude: '28.4700000', longitude: '77.5000000' };
  const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  const admin = { userId: '', phone: '', sessionId: '', roles: ['admin'] };

  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let cart: CartService;
  let menus: MenusService;
  let home: CustomerHomeController;
  let orders: OrdersService;
  let payments: PaymentsService;
  let assignment: RiderAssignmentService;
  let worker: OfferExpirationWorker;
  let shopOrders: RestaurantOrdersService;
  let operations: AdminOperationsService;
  let management: AdminManagementService;
  let restaurants: RestaurantsService;

  const pushes: Array<{ title: string; body: string }> = [];
  let customerId: string;
  let addressId: string;
  let riderId: string;
  const userIds: string[] = [];
  const shop: Record<schema.Vertical, { restaurantId: string; outletId: string; itemId: string }> = {} as any;

  const insertOne = async (table: any, values: any): Promise<any> =>
    ((await db.insert(table).values(values).returning()) as any[])[0];

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });

    const distance = (a: any, b: any) => calculateDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude);
    const routing = {
      isAvailable: () => true,
      getStraightLineDistanceKm: distance,
      getRoute: async ({ origin, destination }: any) => ({
        distanceMeters: Math.round(distance(origin, destination) * 1000),
        durationSeconds: 300,
        provider: 'google',
        status: 'OK',
      }),
    };
    const push = async (message: { title: string; body: string }) => {
      pushes.push({ title: message.title, body: message.body });
    };
    const notifications = {
      notifyRider: async () => undefined,
      notifyOutletStaff: async () => undefined,
      notifyOutletForOrder: async () => undefined,
      notifyCustomer: push,
      notifyCustomerForOrder: push,
    } as any;
    const publisher = new Proxy({}, { get: () => () => undefined }) as any;
    const finance = new FinancialSettingsService(db as any);
    const config = { get: (key: string, fallback?: unknown) => process.env[key] ?? fallback } as any;
    const offers = { cleanupDeliveryForCancelledOrder: async () => ({}) } as any;

    cart = new CartService(db as any, finance, routing as any);
    const outletAuth = new OutletAuthorizationService(db as any);
    menus = new MenusService(db as any, outletAuth);
    home = new CustomerHomeController(db as any, menus);
    restaurants = new RestaurantsService(db as any, outletAuth);
    payments = new PaymentsService(db as any, config, publisher, notifications);
    const refunds = { initiateOrderRefund: async () => undefined } as any;
    orders = new OrdersService(db as any, cart, refunds, publisher, finance, offers, routing as any);
    assignment = new RiderAssignmentService(db as any, notifications, publisher);
    worker = new OfferExpirationWorker(db as any, assignment, notifications);
    shopOrders = new RestaurantOrdersService(db as any, refunds, assignment, offers, notifications);
    operations = new AdminOperationsService(db as any, assignment, payments, publisher);
    management = new AdminManagementService(db as any);

    const user = async (fullName: string, prefix: string) => {
      const row = await insertOne(schema.users, { fullName, phone: `+91${prefix}${tag.slice(-8)}` });
      userIds.push(row.id);
      return row.id as string;
    };
    customerId = await user('Grocery Customer', '90');
    admin.userId = await user('Grocery Admin', '91');
    const riderUserId = await user('Grocery Rider', '92');
    addressId = (
      await insertOne(schema.customerAddresses, {
        userId: customerId,
        label: 'Home',
        addressLine1: 'QA House',
        city: 'Greater Noida',
        postalCode: '201310',
        ...HOME,
      })
    ).id;
    riderId = (
      await insertOne(schema.riders, {
        userId: riderUserId,
        fullName: 'Grocery Rider',
        verificationStatus: 'approved',
        availabilityStatus: 'available',
        isOnline: true,
      })
    ).id;

    for (const vertical of ['restaurant', 'grocery'] as const) {
      // The same admin and menu code creates both kinds of shop.
      const restaurant = await restaurants.createRestaurant(
        { name: `QA ${vertical}`, slug: `qa-${vertical}-${tag}`, ...(vertical === 'grocery' ? { vertical } : {}) },
        admin,
      );
      const outlet = await restaurants.createOutlet(
        restaurant.id,
        {
          name: `QA ${vertical} outlet`,
          phone: '9876543210',
          address: 'QA',
          latitude: Number(OUTLET.latitude),
          longitude: Number(OUTLET.longitude),
        },
        admin,
      );
      const category = await menus.createCategory(outlet.id, { name: `QA ${vertical} items ${tag}` }, admin);
      const item = await menus.createMenuItem(
        outlet.id,
        {
          categoryId: category.id,
          name: `Onion ${tag}`,
          basePrice: 40,
          ...(vertical === 'grocery' ? { packSize: '500 g' } : {}),
        },
        admin,
      );
      shop[vertical] = { restaurantId: restaurant.id, outletId: outlet.id, itemId: item.id };
    }
  });

  beforeEach(async () => {
    process.env.GROCERY_CHECKOUT_ENABLED = 'true';
    pushes.length = 0;
    await db
      .update(schema.riders)
      .set({ currentActiveOrdersCount: 0, availabilityStatus: 'available' })
      .where(eq(schema.riders.id, riderId));
    await db.delete(schema.riderLocations).where(eq(schema.riderLocations.riderId, riderId));
    await db
      .insert(schema.riderLocations)
      .values({ riderId, ...OUTLET, capturedAt: new Date(), updatedAt: new Date() });
  });

  afterEach(async () => {
    delete process.env.GROCERY_CHECKOUT_ENABLED;
    const mine = await db
      .select({ id: schema.orders.id })
      .from(schema.orders)
      .where(eq(schema.orders.customerId, customerId));
    const ids = mine.map((order) => order.id);
    if (ids.length) {
      await db.delete(schema.deliveryAssignmentAttempts).where(inArray(schema.deliveryAssignmentAttempts.orderId, ids));
      await db.delete(schema.deliveries).where(inArray(schema.deliveries.orderId, ids));
      await db.delete(schema.payments).where(inArray(schema.payments.orderId, ids));
      await db.delete(schema.orders).where(inArray(schema.orders.id, ids));
    }
    await db.delete(schema.customerCarts).where(eq(schema.customerCarts.customerId, customerId));
  });

  afterAll(async () => {
    if (!pool) return;
    const restaurantIds = Object.values(shop).map((row) => row.restaurantId);
    await db.delete(schema.auditLogs).where(eq(schema.auditLogs.performedByUserId, admin.userId));
    await db.delete(schema.riders).where(eq(schema.riders.id, riderId));
    await db.delete(schema.menuItems).where(inArray(schema.menuItems.restaurantId, restaurantIds));
    await db.delete(schema.restaurantOutlets).where(inArray(schema.restaurantOutlets.restaurantId, restaurantIds));
    await db.delete(schema.restaurants).where(inArray(schema.restaurants.id, restaurantIds));
    await db.delete(schema.users).where(inArray(schema.users.id, userIds));
    await pool.end();
  });

  const addTo = (vertical: schema.Vertical) =>
    cart.addItem(
      customerId,
      { outletId: shop[vertical].outletId, menuItemId: shop[vertical].itemId, quantity: 2 },
      // Food is asked for the old way: no section at all.
      vertical === 'grocery' ? vertical : undefined,
    );
  const checkout = (vertical: schema.Vertical, extra = {}) =>
    orders.checkout(customerId, {
      deliveryAddressId: addressId,
      ...(vertical === 'grocery' ? { vertical } : {}),
      ...extra,
    });
  const pay = async (orderId: string) => {
    const [payment] = await db.select().from(schema.payments).where(eq(schema.payments.orderId, orderId));
    return payments.finalizeCapturedPayment({
      orderId,
      paymentId: payment.id,
      providerPaymentId: `pay_${orderId}`,
      source: 'test',
    } as any);
  };
  const placed = async (vertical: schema.Vertical) => {
    await addTo(vertical);
    const order = await checkout(vertical);
    await pay(order.id);
    return order.id;
  };
  const move = (orderId: string, status: RestaurantUpdatableStatus) =>
    shopOrders.updateOrderStatus(admin.userId, admin.roles, orderId, { status });
  const deliveriesOf = (orderId: string) =>
    db.select().from(schema.deliveries).where(eq(schema.deliveries.orderId, orderId));

  describe('discovery', () => {
    it('never shows a grocery shop unless grocery is asked for', async () => {
      const { restaurant, grocery } = shop;
      const idsOf = (list: Array<{ id: string }>) => list.map((outlet) => outlet.id);

      const food = idsOf(await menus.getPublicActiveOutlets());
      expect(food).toContain(restaurant.outletId);
      expect(food).not.toContain(grocery.outletId);
      const shops = await menus.getPublicActiveOutlets(undefined, undefined, 'grocery');
      expect(idsOf(shops)).toContain(grocery.outletId);
      expect(shops.every((outlet) => outlet.vertical === 'grocery')).toBe(true);

      const foodHome = idsOf((await home.feed()).outlets);
      expect(foodHome).toContain(restaurant.outletId);
      expect(foodHome).not.toContain(grocery.outletId);
      const groceryHome = await home.feed(undefined, undefined, 'grocery');
      expect(idsOf(groceryHome.outlets)).toContain(grocery.outletId);
      expect(groceryHome.sections).toEqual([]);

      const foodSearch = await home.search(tag);
      expect(foodSearch.dishes.map((match) => match.dish.id)).toEqual([restaurant.itemId]);
      const grocerySearch = await home.search(tag, undefined, undefined, 'grocery');
      expect(grocerySearch.dishes.map((match) => match.dish)).toEqual([
        expect.objectContaining({ id: grocery.itemId, packSize: '500 g' }),
      ]);
    });

    it('does not offer grocery shops or items in the food home editor', async () => {
      const { catalog } = await home.editor();
      const ids = Object.values(catalog).flat().map((row) => row.id);
      expect(ids).toEqual(expect.arrayContaining([shop.restaurant.restaurantId, shop.restaurant.outletId, shop.restaurant.itemId]));
      for (const id of Object.values(shop.grocery)) expect(ids).not.toContain(id);
    });

    it('stores, returns and clears the pack size', async () => {
      const { outletId, itemId } = shop.grocery;
      expect((await menus.listMenuItemsForOutlet(outletId))[0].packSize).toBe('500 g');
      expect((await menus.updateMenuItem(itemId, { packSize: '' }, admin)).packSize).toBeNull();
      expect((await menus.updateMenuItem(itemId, { packSize: '500 g' }, admin)).packSize).toBe('500 g');
      expect((await menus.updateMenuItem(itemId, { isAvailable: true }, admin)).packSize).toBe('500 g');
      expect((await menus.listMenuItemsForOutlet(shop.restaurant.outletId))[0].packSize).toBeNull();
    });
  });

  describe('carts', () => {
    it('keeps one cart per section and changes only the one asked for', async () => {
      await addTo('restaurant');
      const grocery = await addTo('grocery');
      expect(grocery).toMatchObject({ vertical: 'grocery', outletId: shop.grocery.outletId, itemCount: 2 });
      expect(grocery!.items[0].packSize).toBe('500 g');
      const food = await cart.getCart(customerId);
      expect(food).toMatchObject({ vertical: 'restaurant', outletId: shop.restaurant.outletId, itemCount: 2 });

      await expect(cart.updateItemQuantity(customerId, grocery!.items[0].id, { quantity: 5 })).rejects.toThrow(NotFoundException);
      await expect(
        cart.updateItemQuantity(customerId, grocery!.items[0].id, { quantity: 5 }, 'grocery'),
      ).resolves.toMatchObject({ vertical: 'grocery', itemCount: 5 });

      await cart.clearCart(customerId);
      expect(await cart.getCart(customerId)).toBeNull();
      expect(await cart.getCart(customerId, undefined, 'grocery')).toMatchObject({ itemCount: 5 });
      expect(await cart.removeItem(customerId, grocery!.items[0].id, 'grocery')).toBeNull();
    });

    it('refuses an item of the other section', async () => {
      const item = (vertical: schema.Vertical) => ({
        outletId: shop[vertical].outletId,
        menuItemId: shop[vertical].itemId,
        quantity: 1,
      });
      await expect(cart.addItem(customerId, item('grocery'))).rejects.toThrow(BadRequestException);
      await expect(cart.addItem(customerId, item('restaurant'), 'grocery')).rejects.toThrow(BadRequestException);
      expect(await cart.getCart(customerId, undefined, 'grocery')).toBeNull();
    });

    it('adds the rider search after packing to the grocery delivery time only', async () => {
      await addTo('restaurant');
      await addTo('grocery');
      const food = await cart.getDeliveryEstimate(customerId, addressId);
      const grocery = await cart.getDeliveryEstimate(customerId, addressId, 'grocery');
      expect(grocery.deliveryEta!.minMinutes).toBe(food.deliveryEta!.minMinutes + 5);
    });
  });

  describe('checkout and active orders', () => {
    it('is closed for grocery unless switched on, and food is not affected', async () => {
      delete process.env.GROCERY_CHECKOUT_ENABLED;
      await addTo('restaurant');
      await addTo('grocery');
      await expect(checkout('grocery')).rejects.toThrow(ServiceUnavailableException);
      await expect(checkout('restaurant')).resolves.toMatchObject({ vertical: 'restaurant' });
      expect(await cart.getCart(customerId, undefined, 'grocery')).not.toBeNull();

      process.env.GROCERY_CHECKOUT_ENABLED = 'true';
      const pending = await checkout('grocery');
      delete process.env.GROCERY_CHECKOUT_ENABLED;
      await expect(payments.createPaymentSession(customerId, pending.id)).rejects.toThrow(ServiceUnavailableException);
    });

    it('allows several active orders at once and reports each section on its own', async () => {
      const foodId = await placed('restaurant');
      const groceryId = await placed('grocery');

      const food = await orders.getActiveCustomerOrder(customerId);
      expect(food.activeOrder).toMatchObject({ id: foodId, vertical: 'restaurant', status: 'placed' });
      const grocery = await orders.getActiveCustomerOrder(customerId, 'grocery');
      expect(grocery.activeOrder).toMatchObject({ id: groceryId, vertical: 'grocery', status: 'placed' });

      const listed = async (vertical?: schema.Vertical) =>
        (await orders.listCustomerOrders(customerId, { page: 1, limit: 20, vertical })).orders.map((order) => order.id);
      expect(await listed()).toEqual([foodId]);
      expect(await listed('grocery')).toEqual([groceryId]);

      expect((await orders.getActiveCustomerOrders(customerId)).count).toBe(2);

      // No limit on simultaneous active orders: a second grocery order is allowed.
      await addTo('grocery');
      await expect(checkout('grocery')).resolves.toMatchObject({ vertical: 'grocery' });
      const [line] = await db.select().from(schema.orderItems).where(eq(schema.orderItems.orderId, groceryId));
      expect(line).toMatchObject({ itemName: `Onion ${tag} (500 g)`, menuItemId: shop.grocery.itemId });
    });

    it('counts orders the shop has not accepted yet towards the free deliveries', async () => {
      // Three free deliveries by default; all three orders are still waiting for the shop.
      for (const vertical of ['restaurant', 'grocery', 'restaurant'] as const) {
        await addTo(vertical);
        const order = await checkout(vertical);
        expect(Number(order.deliveryFee)).toBe(0);
        await pay(order.id);
      }

      expect(Number((await addTo('grocery'))!.deliveryFee)).toBeGreaterThan(0);
      expect(Number((await checkout('grocery')).deliveryFee)).toBeGreaterThan(0);
    });

    it('does not answer a grocery checkout with a food order that used the same key', async () => {
      const idempotencyKey = `key-${tag}`;
      await addTo('restaurant');
      const food = await checkout('restaurant', { idempotencyKey });
      await expect(checkout('restaurant', { idempotencyKey })).resolves.toMatchObject({ id: food.id });
      await addTo('grocery');
      await expect(checkout('grocery', { idempotencyKey })).rejects.toThrow(ConflictException);
    });

    it('cancels and does not dispatch a grocery order the shop never accepts', async () => {
      const orderId = await placed('grocery');
      await db
        .update(schema.orderStatusHistory)
        .set({ createdAt: new Date(Date.now() - 11 * 60_000) })
        .where(eq(schema.orderStatusHistory.orderId, orderId));
      expect(await orders.autoCancelUnacceptedOrders(10, 20, { outletId: shop.grocery.outletId })).toBe(1);
      const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
      expect(order).toMatchObject({ status: 'cancelled', cancellationReason: 'Shop did not accept the order within 10 minutes' });
    });
  });

  describe('dispatch', () => {
    it('assigns a rider to food as soon as the restaurant accepts', async () => {
      const orderId = await placed('restaurant');
      const result = await move(orderId, RestaurantUpdatableStatus.CONFIRMED);
      expect(result.assignment).toMatchObject({ assigned: true, riderId });
      expect(await deliveriesOf(orderId)).toEqual([expect.objectContaining({ status: 'accepted', riderId })]);
      expect(pushes.map((push) => push.body)).toEqual(
        expect.arrayContaining([
          'A delivery partner is assigned to your order and is heading to the restaurant.',
          expect.stringContaining('Waiting for the restaurant to confirm.'),
        ]),
      );
    });

    it('looks for a grocery rider only after the shop has packed the order', async () => {
      const orderId = await placed('grocery');
      const dispatchState = async () =>
        (await shopOrders.getOrderDetails(admin.userId, admin.roles, orderId)).dispatch.state;

      for (const status of [RestaurantUpdatableStatus.CONFIRMED, RestaurantUpdatableStatus.PREPARING]) {
        const result = await move(orderId, status);
        expect(result.assignment).toBeNull();
        // Neither an admin retry nor the worker may assign early, even with an unassigned delivery.
        await expect(operations.retryDispatch(admin.userId, orderId)).rejects.toThrow(BadRequestException);
        await db.insert(schema.deliveries).values({ orderId, status: 'unassigned' });
        await worker.processUnassignedDeliveries();
        expect(await deliveriesOf(orderId)).toEqual([
          expect.objectContaining({ status: 'unassigned', riderId: null, lastDispatchAttemptAt: null }),
        ]);
        await db.delete(schema.deliveries).where(eq(schema.deliveries.orderId, orderId));
        expect(await dispatchState()).toBe('not_started');
      }

      const ready = await move(orderId, RestaurantUpdatableStatus.READY_FOR_PICKUP);
      expect(ready.assignment).toMatchObject({ assigned: true, riderId });
      expect(await dispatchState()).toBe('assigned');
      const texts = pushes.map((push) => `${push.title} ${push.body}`).join('\n');
      expect(texts).toContain('Order Being Packed');
      expect(texts).toContain('heading to the shop');
      expect(texts).not.toMatch(/restaurant(?! outlet)|food|kitchen/i);
    });

    it('lets the worker finish a packed order whose direct dispatch never ran', async () => {
      const orderId = await placed('grocery');
      await move(orderId, RestaurantUpdatableStatus.CONFIRMED);
      await move(orderId, RestaurantUpdatableStatus.PREPARING);
      const crashed = jest.spyOn(assignment, 'assignOrder').mockRejectedValueOnce(new Error('server stopped'));
      await move(orderId, RestaurantUpdatableStatus.READY_FOR_PICKUP);
      crashed.mockRestore();
      expect(await deliveriesOf(orderId)).toEqual([expect.objectContaining({ status: 'unassigned' })]);

      await worker.processUnassignedDeliveries();
      expect(await deliveriesOf(orderId)).toEqual([expect.objectContaining({ status: 'accepted', riderId })]);
    });

    it('still lets the worker dispatch food that is being cooked', async () => {
      const orderId = await placed('restaurant');
      await db.update(schema.orders).set({ status: 'preparing' }).where(eq(schema.orders.id, orderId));
      await db.insert(schema.deliveries).values({ orderId, status: 'unassigned' });
      await worker.processUnassignedDeliveries();
      expect(await deliveriesOf(orderId)).toEqual([expect.objectContaining({ status: 'accepted', riderId })]);
    });
  });

  describe('admin lists', () => {
    it('shows both sections without a filter and one with it', async () => {
      const foodId = await placed('restaurant');
      const groceryId = await placed('grocery');
      const listed = async (vertical?: schema.Vertical) =>
        (await operations.listOrders({ page: 1, limit: 20, customerId, vertical })).data;
      expect((await listed()).map((row: any) => row.orderId).sort()).toEqual([foodId, groceryId].sort());
      expect(await listed('grocery')).toEqual([expect.objectContaining({ orderId: groceryId, vertical: 'grocery' })]);
      expect(await listed('restaurant')).toEqual([expect.objectContaining({ orderId: foodId, vertical: 'restaurant' })]);

      await move(foodId, RestaurantUpdatableStatus.CONFIRMED);
      const active = async (vertical?: schema.Vertical) =>
        (await operations.getActiveDeliveries({ page: 1, limit: 20, riderId, vertical })).data.map((row) => row.vertical);
      expect(await active()).toEqual(['restaurant']);
      expect(await active('grocery')).toEqual([]);

      const applications = async (vertical?: schema.Vertical) =>
        (await management.listRestaurantApplications({ page: 1, limit: 20, search: tag, vertical })).data.map((row: any) => row.id);
      expect((await applications()).sort()).toEqual([shop.restaurant.restaurantId, shop.grocery.restaurantId].sort());
      expect(await applications('grocery')).toEqual([shop.grocery.restaurantId]);
      const shops = (await restaurants.listRestaurants({ page: 1, limit: 100, vertical: 'grocery' })).items;
      expect(shops.every((row) => row.vertical === 'grocery')).toBe(true);
      expect(shops.map((row) => row.id)).toContain(shop.grocery.restaurantId);
    });
  });

  it('copies the section of the shop to a new outlet', async () => {
    const rows = await db
      .select({ vertical: schema.restaurantOutlets.vertical })
      .from(schema.restaurantOutlets)
      .innerJoin(
        schema.restaurants,
        and(
          eq(schema.restaurants.id, schema.restaurantOutlets.restaurantId),
          eq(schema.restaurants.id, shop.grocery.restaurantId),
        ),
      );
    expect(rows).toEqual([{ vertical: 'grocery' }]);
  });
});
