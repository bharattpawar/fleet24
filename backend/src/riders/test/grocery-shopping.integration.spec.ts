import { randomUUID } from 'crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { asc, eq, inArray } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { MediaController } from '../../media/media.controller';
import { RestaurantOrdersService } from '../../orders/restaurant-orders.service';
import { PaymentsService } from '../../payments/payments.service';
import * as schema from '../../database/schema';
import { SaveGroceryPurchaseDto } from '../dto/grocery-shopping.dto';
import { GroceryShoppingService } from '../grocery-shopping.service';
import { OfferExpirationWorker } from '../offer-expiration.worker';
import { RiderAssignmentService } from '../rider-assignment.service';
import { RiderOffersService } from '../rider-offers.service';

/**
 * A grocery order from payment to delivery against a REAL Postgres.
 * Run ONLY against an isolated, migrated test database on localhost.
 */
describe('Grocery shopping (database)', () => {
  const tag = `${Date.now()}${Math.floor(Math.random() * 1000)}`;
  // Far from other suites' riders, so the nearest rider is always one of ours.
  const SHOP = { latitude: 24.46, longitude: 73.5 };
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let payments: PaymentsService;
  let assignment: RiderAssignmentService;
  let offers: RiderOffersService;
  let worker: OfferExpirationWorker;
  let shopping: GroceryShoppingService;
  const publisher = {
    publishOrderCreated: jest.fn(),
    publishDeliveryAssigned: jest.fn(),
    publishRiderAssigned: jest.fn(),
    publishStatusUpdated: jest.fn(),
    publishStatusUpdatedToRider: jest.fn(),
    publishDeliveryCompleted: jest.fn(),
  };
  const notifications = {
    notifyRider: jest.fn(async () => undefined),
    notifyCustomer: jest.fn(async () => undefined),
    notifyCustomerForOrder: jest.fn<Promise<void>, [any]>(async () => undefined),
    notifyOutletForOrder: jest.fn(async () => undefined),
    notifyOutletStaff: jest.fn(async () => undefined),
  };

  let customerId: string;
  let shopId: string;
  let hiddenShopId: string;
  let farShopId: string;
  let categoryId: string;
  let productId: string;
  const outlets: Record<schema.Vertical, { restaurantId: string; outletId: string }> = {} as any;
  const riders: { userId: string; id: string }[] = [];

  const insertOne = async (table: any, values: any): Promise<any> =>
    ((await db.insert(table).values(values).returning()) as any[])[0];

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });
    payments = new PaymentsService(
      db as any,
      { get: (_key: string, fallback?: unknown) => fallback } as any,
      publisher as any,
      notifications as any,
    );
    assignment = new RiderAssignmentService(db as any, notifications as any, publisher as any);
    offers = new RiderOffersService(
      db as any,
      assignment,
      notifications as any,
      { get: () => undefined } as any,
      publisher as any,
      { calculateLocationFreshness: () => ({ freshness: 'live', ageSeconds: 0 }) } as any,
      { recordDeliveryEarning: async () => undefined } as any,
      { consumeRestaurantDeliveryCredit: async () => undefined } as any,
    );
    worker = new OfferExpirationWorker(db as any, assignment, notifications as any);
    shopping = new GroceryShoppingService(db as any, assignment);

    customerId = (await insertOne(schema.users, { fullName: 'Grocery shopping QA' })).id;
    for (let i = 0; i < 2; i += 1) {
      const user = await insertOne(schema.users, { fullName: `Grocery rider ${i}` });
      const rider = await insertOne(schema.riders, {
        userId: user.id,
        fullName: `Grocery rider ${i}`,
        verificationStatus: 'approved',
      });
      riders.push({ userId: user.id, id: rider.id });
    }
    for (const vertical of ['restaurant', 'grocery'] as const) {
      const restaurant = await insertOne(schema.restaurants, {
        name: `Shopping QA ${vertical}`,
        slug: `shopping-qa-${vertical}-${tag}`,
        vertical,
      });
      const outlet = await insertOne(schema.restaurantOutlets, {
        restaurantId: restaurant.id,
        name: 'QA outlet',
        phone: '9876543210',
        address: 'QA',
        vertical,
        // The grocery outlet is out of every rider's reach: dispatch must search near the shop.
        latitude: vertical === 'grocery' ? '25.4600000' : String(SHOP.latitude),
        longitude: String(SHOP.longitude),
      });
      outlets[vertical] = { restaurantId: restaurant.id, outletId: outlet.id };
    }
    const shop = (name: string, latitude: number, isActive = true) =>
      insertOne(schema.kiranaShops, {
        name,
        address: 'QA road',
        latitude: String(latitude),
        longitude: String(SHOP.longitude),
        isActive,
      });
    shopId = (await shop('QA Kirana', SHOP.latitude)).id;
    hiddenShopId = (await shop('QA closed', SHOP.latitude, false)).id;
    farShopId = (await shop('QA far', SHOP.latitude + 0.2)).id;
    categoryId = (
      await insertOne(schema.productCategories, { name: 'QA', slug: `shopping-qa-${tag}` })
    ).id;
    productId = (
      await insertOne(schema.products, {
        categoryId,
        name: 'Onion',
        packSize: '1',
        packUnit: 'kg',
        mrp: '50',
        sellingPrice: '40',
        imageUrls: ['media:onion'],
      })
    ).id;
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    await clearOrders();
    for (const [i, rider] of riders.entries()) {
      await db
        .update(schema.riders)
        .set({ availabilityStatus: 'available', isOnline: true, currentActiveOrdersCount: 0 })
        .where(eq(schema.riders.id, rider.id));
      await db.delete(schema.riderLocations).where(eq(schema.riderLocations.riderId, rider.id));
      await insertOne(schema.riderLocations, {
        riderId: rider.id,
        latitude: String(SHOP.latitude + 0.001 * (i + 1)),
        longitude: String(SHOP.longitude),
      });
    }
  });

  const clearOrders = async () => {
    const ids = (
      await db
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(eq(schema.orders.customerId, customerId))
    ).map((order) => order.id);
    if (ids.length === 0) return;
    for (const table of [
      schema.groceryPurchases,
      schema.groceryBillPhotos,
      schema.deliveryAssignmentAttempts,
      schema.deliveries,
      schema.payments,
    ]) {
      await db.delete(table).where(inArray(table.orderId, ids));
    }
    await db.delete(schema.orders).where(inArray(schema.orders.id, ids));
  };

  afterAll(async () => {
    if (!pool) return;
    await clearOrders();
    await db.delete(schema.products).where(eq(schema.products.id, productId));
    await db.delete(schema.productCategories).where(eq(schema.productCategories.id, categoryId));
    await db
      .delete(schema.kiranaShops)
      .where(inArray(schema.kiranaShops.id, [shopId, hiddenShopId, farShopId]));
    const places = Object.values(outlets);
    await db.delete(schema.restaurantOutlets).where(
      inArray(
        schema.restaurantOutlets.id,
        places.map((place) => place.outletId),
      ),
    );
    await db.delete(schema.restaurants).where(
      inArray(
        schema.restaurants.id,
        places.map((place) => place.restaurantId),
      ),
    );
    await db.delete(schema.riders).where(
      inArray(
        schema.riders.id,
        riders.map((rider) => rider.id),
      ),
    );
    await db
      .delete(schema.users)
      .where(inArray(schema.users.id, [customerId, ...riders.map((rider) => rider.userId)]));
    await pool.end();
  });

  const orderRow = async (id: string) =>
    (await db.select().from(schema.orders).where(eq(schema.orders.id, id)))[0];
  const deliveryRow = async (id: string) =>
    (await db.select().from(schema.deliveries).where(eq(schema.deliveries.orderId, id)))[0];
  const historyOf = async (id: string) =>
    (
      await db
        .select()
        .from(schema.orderStatusHistory)
        .where(eq(schema.orderStatusHistory.orderId, id))
        .orderBy(asc(schema.orderStatusHistory.createdAt))
    ).map((row) => row.newStatus);

  /** An order waiting for payment, paid through the real capture code. Lines: 3 onions, 1 milk. */
  const pay = async (vertical: schema.Vertical = 'grocery') => {
    const order = await insertOne(schema.orders, {
      orderNumber: `SHP-${tag}-${randomUUID().slice(0, 6)}`,
      customerId,
      outletId: outlets[vertical].outletId,
      vertical,
      status: 'pending_payment',
      itemTotal: '148.00',
      deliveryFee: '0.00',
      taxAmount: '0.00',
      totalPayable: '148.00',
      deliveryAddressSnapshot:
        vertical === 'grocery'
          ? { feeReference: { type: 'kirana_shop', id: shopId, ...SHOP } }
          : {},
      deliveryLatitude: String(SHOP.latitude + 0.005),
      deliveryLongitude: String(SHOP.longitude),
    });
    const line = (itemName: string, quantity: number, extra = {}) =>
      insertOne(schema.orderItems, {
        orderId: order.id,
        itemName,
        unitPrice: '37.00',
        quantity,
        totalPrice: (37 * quantity).toFixed(2),
        ...extra,
      });
    const onion = (await line('Onion (1 kg)', 3, vertical === 'grocery' ? { productId } : {})).id;
    const milk = (await line('Toned Milk (500 ml)', 1)).id;
    const payment = await insertOne(schema.payments, {
      orderId: order.id,
      provider: 'razorpay',
      amount: '148.00',
      status: 'pending',
    });
    const captured = await payments.finalizeCapturedPayment({
      orderId: order.id,
      paymentId: payment.id,
      providerPaymentId: `pay_${order.id}`,
      source: 'webhook',
    } as any);
    return { orderId: order.id as string, onion: onion as string, milk: milk as string, captured };
  };
  const startShopping = async () => {
    const order = await pay();
    await worker.processUnassignedDeliveries();
    await offers.confirmArrival(riders[0].userId, order.orderId);
    return order;
  };
  let photoSeed = 0;
  const photo = () => {
    const png = Buffer.alloc(64);
    png.writeUInt32BE(0x89504e47, 0);
    png.writeUInt32BE(0x0d0a1a0a, 4);
    png.writeUInt32BE(800, 16);
    png.writeUInt32BE(600, 20);
    png.writeUInt32BE((photoSeed += 1), 40);
    return png;
  };
  const bill = async (
    orderId: string,
    found: [string, number][],
    extra: Partial<SaveGroceryPurchaseDto> = {},
  ): Promise<SaveGroceryPurchaseDto> => ({
    kiranaShopId: shopId,
    itemsFound: found.map(([orderItemId, quantity]) => ({ orderItemId, quantity })),
    itemsMissing: [],
    billTotal: 120.5,
    billPhotoId: (await shopping.uploadBillPhoto(riders[0].userId, orderId, photo())).id,
    upiReference: 'UPI123',
    ...extra,
  });
  const save = (orderId: string, dto: SaveGroceryPurchaseDto, id: string = randomUUID()) =>
    shopping.savePurchase(riders[0].userId, orderId, id, dto);

  it('sends a paid grocery order to riders by itself, near the shop, without asking an outlet', async () => {
    const { orderId, captured } = await pay();
    expect(captured).toMatchObject({ orderStatus: 'confirmed', isConflict: false });
    expect(await orderRow(orderId)).toMatchObject({ status: 'confirmed' });
    expect(await deliveryRow(orderId)).toMatchObject({ status: 'unassigned', riderId: null });
    expect(publisher.publishOrderCreated).not.toHaveBeenCalled();
    expect(notifications.notifyOutletStaff).not.toHaveBeenCalled();

    await worker.processUnassignedDeliveries();
    expect(await deliveryRow(orderId)).toMatchObject({ status: 'accepted', riderId: riders[0].id });
    expect(await historyOf(orderId)).toEqual(['placed', 'confirmed']);
  });

  it('goes from shopping with two bills to delivered, and the customer sees every stage', async () => {
    const stage = async (orderId: string) =>
      (await offers.getDeliveryForCustomer(customerId, orderId)).groceryStage;
    const rider = riders[0].userId;
    const { orderId, onion, milk } = await pay();
    expect(await stage(orderId)).toBe('finding_rider');
    await worker.processUnassignedDeliveries();
    expect(await stage(orderId)).toBe('rider_assigned');
    await offers.confirmArrival(rider, orderId);
    await offers.confirmArrival(rider, orderId); // a retry changes nothing
    expect(await stage(orderId)).toBe('shopping');

    const first = await save(
      orderId,
      await bill(orderId, [[onion, 2]], {
        itemsMissing: [
          { orderItemId: onion, quantity: 1 },
          { orderItemId: milk, quantity: 1 },
        ],
      }),
    );
    expect(first.allItemsBought).toBe(false);
    expect(first.items).toEqual([
      {
        orderItemId: onion,
        name: 'Onion',
        unitLabel: '1 kg',
        imageUrl: 'media:onion',
        quantity: 3,
        boughtQuantity: 2,
        remainingQuantity: 1,
      },
      expect.objectContaining({ name: 'Toned Milk', unitLabel: '500 ml', remainingQuantity: 1 }),
    ]);
    await expect(offers.confirmPickup(rider, orderId)).rejects.toMatchObject({
      response: { error: 'GROCERY_ITEMS_MISSING' },
    });
    expect((await orderRow(orderId)).status).toBe('preparing');

    const second = await save(
      orderId,
      await bill(
        orderId,
        [
          [onion, 1],
          [milk, 1],
        ],
        { kiranaShopId: undefined, shopName: 'Corner shop', billTotal: 60 },
      ),
    );
    expect(second.allItemsBought).toBe(true);
    expect(second.purchases.map((purchase) => [purchase.shopName, purchase.billTotal])).toEqual([
      ['QA Kirana', 120.5],
      ['Corner shop', 60],
    ]);

    await offers.confirmPickup(rider, orderId);
    await offers.confirmPickup(rider, orderId); // a retry changes nothing and tells nobody again
    expect(
      notifications.notifyCustomerForOrder.mock.calls.filter(
        ([message]) => message.type === 'order_picked_up',
      ),
    ).toHaveLength(1);
    expect(await stage(orderId)).toBe('on_the_way');
    await expect(save(orderId, await bill0(orderId, milk))).rejects.toThrow(ConflictException);

    await offers.confirmArrivedCustomer(rider, orderId);
    expect(await stage(orderId)).toBe('arrived');
    await offers.completeDelivery(rider, orderId);
    expect(await stage(orderId)).toBe('delivered');
    expect(await historyOf(orderId)).toEqual([
      'placed',
      'confirmed',
      'preparing',
      'out_for_delivery',
      'delivered',
    ]);
  });
  /** A "nothing here" visit, which needs no photo. */
  const bill0 = async (_orderId: string, item: string): Promise<SaveGroceryPurchaseDto> => ({
    kiranaShopId: shopId,
    itemsFound: [],
    itemsMissing: [{ orderItemId: item, quantity: 1 }],
  });

  it('books a retried purchase once, lets it be corrected, and never goes above the order', async () => {
    const { orderId, onion, milk } = await startShopping();
    const id = randomUUID();
    const dto = await bill(orderId, [[onion, 2]]);
    const results = await Promise.all([
      save(orderId, dto, id),
      save(orderId, dto, id),
      save(orderId, dto, id),
    ]);
    expect(results.every((view) => view.purchases.length === 1)).toBe(true);

    const corrected = await save(
      orderId,
      { ...dto, itemsFound: [{ orderItemId: onion, quantity: 3 }] },
      id,
    );
    expect(corrected.items[0]).toMatchObject({ boughtQuantity: 3, remainingQuantity: 0 });

    await expect(save(orderId, await bill(orderId, [[onion, 1]]))).rejects.toThrow('Only 0 of');
    await expect(save(orderId, await bill(orderId, [[milk, 2]]))).rejects.toThrow('Only 1 of');
    await expect(
      save(
        orderId,
        await bill(orderId, [[milk, 1]], { itemsMissing: [{ orderItemId: milk, quantity: 1 }] }),
      ),
    ).rejects.toThrow('Only 1 of');
    await expect(save(orderId, await bill(orderId, [[randomUUID(), 1]]))).rejects.toThrow(
      'not part of this order',
    );
    await expect(
      save(
        orderId,
        await bill(orderId, [
          [milk, 1],
          [milk, 1],
        ]),
      ),
    ).rejects.toThrow('only once');

    // Two different bills for the last item at the same moment: one wins.
    const race = await Promise.allSettled(
      (await Promise.all([bill(orderId, [[milk, 1]]), bill(orderId, [[milk, 1]])])).map((one) =>
        save(orderId, one),
      ),
    );
    expect(race.map((result) => result.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('needs a total, a photo of this order and a UPI reference for a bill, and uses a photo once', async () => {
    const { orderId, onion, milk } = await startShopping();
    const dto = await bill(orderId, [[onion, 1]]);
    for (const key of ['billTotal', 'billPhotoId', 'upiReference'] as const) {
      await expect(save(orderId, { ...dto, [key]: undefined })).rejects.toThrow(
        'Add the bill total',
      );
    }
    await expect(save(orderId, { ...dto, billPhotoId: randomUUID() })).rejects.toThrow(
      'Upload the bill photo',
    );
    await expect(save(orderId, { ...dto, kiranaShopId: hiddenShopId })).rejects.toThrow(
      'not available',
    );
    await expect(save(orderId, { ...dto, kiranaShopId: undefined })).rejects.toThrow('Pick a shop');
    await expect(save(orderId, { ...(await bill0(orderId, milk)), billTotal: 10 })).rejects.toThrow(
      'has no bill',
    );
    await save(orderId, dto);
    await expect(
      save(orderId, { ...dto, itemsFound: [{ orderItemId: milk, quantity: 1 }] }),
    ).rejects.toThrow('already used');
  });

  it('lists only active shops near the rider, nearest first', async () => {
    const { orderId } = await startShopping();
    const shops = await shopping.listShops(riders[0].userId, orderId);
    expect(shops.map((shop) => shop.id)).toEqual([shopId]);
    expect(shops[0]).toMatchObject({ name: 'QA Kirana', distanceMeters: 111 });
  });

  it('refuses a rider who is not assigned, everywhere', async () => {
    const { orderId, onion } = await startShopping();
    const other = riders[1].userId;
    const dto = await bill(orderId, [[onion, 1]]);
    const attempts = [
      () => shopping.getShopping(other, orderId),
      () => shopping.listShops(other, orderId),
      () => shopping.savePurchase(other, orderId, randomUUID(), dto),
      () => shopping.uploadBillPhoto(other, orderId, photo()),
      () => offers.confirmArrival(other, orderId),
      () => offers.confirmPickup(other, orderId),
    ];
    for (const attempt of attempts) await expect(attempt()).rejects.toThrow(ForbiddenException);
    await expect(shopping.getShopping(customerId, orderId)).rejects.toThrow(NotFoundException);
  });

  it('does not take bills before shopping starts', async () => {
    const { orderId, onion } = await pay();
    await worker.processUnassignedDeliveries();
    await expect(shopping.uploadBillPhoto(riders[0].userId, orderId, photo())).rejects.toThrow(
      'Start shopping',
    );
    await expect(save(orderId, await bill0(orderId, onion))).rejects.toThrow('Start shopping');
  });

  it('shows a bill photo only to its rider and admins, never through public media', async () => {
    const { orderId } = await startShopping();
    const file = photo();
    const { id } = await shopping.uploadBillPhoto(riders[0].userId, orderId, file);
    expect((await shopping.uploadBillPhoto(riders[0].userId, orderId, file)).id).toBe(id);
    await expect(
      shopping.uploadBillPhoto(
        riders[0].userId,
        orderId,
        Buffer.from('not an image, just some text'),
      ),
    ).rejects.toThrow(BadRequestException);

    const read = (userId: string, roles: string[]) => shopping.getBillPhoto({ userId, roles }, id);
    expect((await read(riders[0].userId, ['rider'])).data.equals(file)).toBe(true);
    expect((await read(customerId, ['admin'])).mimeType).toBe('image/png');
    await expect(read(riders[1].userId, ['rider'])).rejects.toThrow(NotFoundException);
    await expect(read(customerId, ['customer'])).rejects.toThrow(NotFoundException);
    await expect(new MediaController(db as any).serve(id, {} as any)).rejects.toThrow(
      NotFoundException,
    );
  });

  it('can be handed to another rider until something is bought, and then stays with the rider', async () => {
    const { orderId, onion } = await startShopping();
    await save(orderId, await bill0(orderId, onion)); // nothing bought yet
    await assignment.releaseDelivery({
      orderId,
      riderId: riders[0].id,
      reason: 'breakdown',
      reassign: false,
    });
    await assignment.assignOrder(orderId);
    const second = riders[1].userId;
    await offers.confirmArrival(second, orderId);
    expect(await historyOf(orderId)).toEqual(['placed', 'confirmed', 'preparing']);

    const photoId = (await shopping.uploadBillPhoto(second, orderId, photo())).id;
    await shopping.savePurchase(second, orderId, randomUUID(), {
      ...(await bill0(orderId, onion)),
      itemsFound: [{ orderItemId: onion, quantity: 1 }],
      billTotal: 40,
      billPhotoId: photoId,
      upiReference: 'UPI9',
    });
    await expect(
      assignment.releaseDelivery({
        orderId,
        riderId: riders[1].id,
        reason: 'breakdown',
        reassign: false,
      }),
    ).rejects.toThrow('already been bought');
    await db
      .update(schema.riders)
      .set({ availabilityStatus: 'offline' })
      .where(eq(schema.riders.id, riders[1].id));
    await db
      .update(schema.deliveries)
      .set({ assignedAt: new Date(Date.now() - 3_600_000) })
      .where(eq(schema.deliveries.orderId, orderId));
    await worker.processUnresponsiveRiders();
    expect(await deliveryRow(orderId)).toMatchObject({
      status: 'at_restaurant',
      riderId: riders[1].id,
    });
  });

  it('cannot be moved past the shopping list by an outlet or admin status change', async () => {
    const { orderId } = await startShopping();
    const kitchen = new RestaurantOrdersService(db as any, {} as any, assignment, offers);
    await expect(
      kitchen.updateOrderStatus(customerId, ['admin'], orderId, {
        status: 'ready_for_pickup',
      } as any),
    ).rejects.toThrow('moved by the rider');
  });

  it('leaves food as it was: the restaurant confirms, and pickup waits for the kitchen', async () => {
    const { orderId, captured } = await pay('restaurant');
    expect(captured.orderStatus).toBe('placed');
    expect(await deliveryRow(orderId)).toBeUndefined();
    expect(publisher.publishOrderCreated).toHaveBeenCalledTimes(1);
    expect(notifications.notifyOutletStaff).toHaveBeenCalledTimes(1);

    const kitchen = new RestaurantOrdersService(db as any, {} as any, assignment, offers);
    const move = (status: string) =>
      kitchen.updateOrderStatus(customerId, ['admin'], orderId, { status } as any);
    const rider = riders[0].userId;
    await move('confirmed');
    expect(await deliveryRow(orderId)).toMatchObject({ status: 'accepted', riderId: riders[0].id });
    await offers.confirmArrival(rider, orderId);
    expect((await orderRow(orderId)).status).toBe('confirmed');
    await expect(offers.confirmArrival(rider, orderId)).rejects.toThrow(BadRequestException);
    await expect(shopping.getShopping(rider, orderId)).rejects.toThrow('not a grocery delivery');
    await move('preparing');
    await expect(offers.confirmPickup(rider, orderId)).rejects.toThrow(
      'has not marked this order ready',
    );
    await move('ready_for_pickup');
    await offers.confirmPickup(rider, orderId);
    expect(await offers.getDeliveryForCustomer(customerId, orderId)).toMatchObject({
      vertical: 'restaurant',
      groceryStage: null,
      orderStatus: 'out_for_delivery',
    });
    await offers.confirmArrivedCustomer(rider, orderId);
    await offers.completeDelivery(rider, orderId);
    expect((await orderRow(orderId)).status).toBe('delivered');
  });
});
