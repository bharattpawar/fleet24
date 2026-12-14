import { Pool } from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { and, eq, inArray } from 'drizzle-orm';
import * as schema from '../../database/schema';
import { RiderAssignmentService } from '../rider-assignment.service';
import { RiderOffersService } from '../rider-offers.service';
import { OfferExpirationWorker } from '../offer-expiration.worker';
import { AdminDashboardService } from '../../admin/admin-dashboard.service';

/**
 * Direct assignment and release against a REAL Postgres: real row locks, real transactions.
 * Writes data, so it refuses to run against anything but localhost.
 */
describe('Direct rider assignment (database)', () => {
  let pool: Pool;
  let db: ReturnType<typeof drizzle<typeof schema>>;
  let service: RiderAssignmentService;
  let customerId: string;
  let restaurantId: string;
  let outletId: string;
  const riderUserIds: string[] = [];
  const riderIds: string[] = [];
  const unique = Date.now().toString().slice(-7);

  beforeAll(async () => {
    const url = process.env.DATABASE_URL;
    if (!url || !['localhost', '127.0.0.1'].includes(new URL(url).hostname)) {
      throw new Error('DATABASE_URL must point to an isolated, migrated database on localhost.');
    }
    pool = new Pool({ connectionString: url, max: 20 });
    db = drizzle(pool, { schema });
    const quiet = { notifyRider: async () => undefined, notifyCustomerForOrder: async () => undefined, notifyOutletForOrder: async () => undefined };
    const publisher = {
      publishDeliveryAssigned: () => undefined,
      publishRiderAssigned: () => undefined,
      publishStatusUpdated: () => undefined,
      publishStatusUpdatedToRider: () => undefined,
    };
    service = new RiderAssignmentService(db as any, quiet as any, publisher as any);

    const [customer] = await db.insert(schema.users).values({ fullName: 'Dispatch Customer', phone: `+9196${unique}1` }).returning();
    customerId = customer.id;
    const [restaurant] = await db.insert(schema.restaurants).values({ name: 'Dispatch Restaurant', slug: `dispatch-${unique}` }).returning();
    restaurantId = restaurant.id;
    const [outlet] = await db
      .insert(schema.restaurantOutlets)
      .values({ restaurantId, name: 'Dispatch Outlet', phone: '9876543210', address: 'Alpha 1', latitude: '28.4682', longitude: '77.5117', deliveryRadiusKm: '5.0' })
      .returning();
    outletId = outlet.id;

    for (let i = 0; i < 2; i += 1) {
      const [user] = await db.insert(schema.users).values({ fullName: `Dispatch Rider ${i}`, phone: `+9195${unique}${i}` }).returning();
      riderUserIds.push(user.id);
      const [rider] = await db
        .insert(schema.riders)
        .values({ userId: user.id, fullName: `Rider ${i}`, verificationStatus: 'approved', availabilityStatus: 'available', isOnline: true })
        .returning();
      riderIds.push(rider.id);
    }
  });

  afterAll(async () => {
    if (!pool) return;
    await clearOrders(customerId);
    await db.delete(schema.riders).where(inArray(schema.riders.id, riderIds));
    await db.delete(schema.restaurantOutlets).where(eq(schema.restaurantOutlets.id, outletId));
    await db.delete(schema.restaurants).where(eq(schema.restaurants.id, restaurantId));
    await db.delete(schema.users).where(inArray(schema.users.id, [customerId, ...riderUserIds]));
    await pool.end();
  });

  beforeEach(async () => {
    await clearOrders(customerId);
    for (const [i, id] of riderIds.entries()) {
      await db
        .update(schema.riders)
        .set({ currentActiveOrdersCount: 0, maxActiveOrders: 2, availabilityStatus: 'available' })
        .where(eq(schema.riders.id, id));
      await db.delete(schema.riderLocations).where(eq(schema.riderLocations.riderId, id));
      // Rider 0 is nearest to the outlet, rider 1 is farther (both inside the radius).
      await db
        .insert(schema.riderLocations)
        .values({ riderId: id, latitude: i === 0 ? '28.4690' : '28.4750', longitude: '77.5120', capturedAt: new Date(), updatedAt: new Date() });
    }
  });

  // Deliveries do not cascade from orders, so children are removed first.
  const clearOrders = async (forCustomer: string) => {
    const ids = (await db.select({ id: schema.orders.id }).from(schema.orders).where(eq(schema.orders.customerId, forCustomer))).map((o) => o.id);
    if (ids.length === 0) return;
    await db.delete(schema.deliveryAssignmentAttempts).where(inArray(schema.deliveryAssignmentAttempts.orderId, ids));
    await db.delete(schema.deliveries).where(inArray(schema.deliveries.orderId, ids));
    await db.delete(schema.orders).where(inArray(schema.orders.id, ids));
  };

  const newOrder = async (label: string, forCustomer: string = customerId) => {
    const [order] = await db
      .insert(schema.orders)
      .values({
        orderNumber: `DSP-${unique}-${label}`,
        customerId: forCustomer,
        outletId,
        status: 'confirmed',
        itemTotal: '100.00',
        deliveryFee: '30.00',
        taxAmount: '5.00',
        totalPayable: '135.00',
        deliveryAddressSnapshot: {},
        deliveryLatitude: '28.4720',
        deliveryLongitude: '77.5150',
      })
      .returning();
    return order.id;
  };
  const rider = async (index: number) => (await db.select().from(schema.riders).where(eq(schema.riders.id, riderIds[index])))[0];
  const deliveriesFor = (orderId: string) => db.select().from(schema.deliveries).where(eq(schema.deliveries.orderId, orderId));

  it('assigns the nearest rider once when the same order is dispatched 10 times at once', async () => {
    const orderId = await newOrder('same');

    const results = await Promise.all(Array.from({ length: 10 }, () => service.assignOrder(orderId)));

    expect(results.every((r) => r.assigned && r.riderId === riderIds[0])).toBe(true);
    const deliveries = await deliveriesFor(orderId);
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0]).toMatchObject({ status: 'accepted', riderId: riderIds[0] });
    expect((await rider(0)).currentActiveOrdersCount).toBe(1);
    const attempts = await db.select().from(schema.deliveryAssignmentAttempts).where(eq(schema.deliveryAssignmentAttempts.orderId, orderId));
    expect(attempts).toHaveLength(1);
  });

  it('never gives one free slot to two different orders dispatched at the same moment', async () => {
    // Only one active order per customer is allowed, so the second order needs its own customer.
    const [other] = await db.insert(schema.users).values({ fullName: 'Second Customer', phone: `+9194${unique}2` }).returning();
    try {
      await db.update(schema.riders).set({ maxActiveOrders: 1 }).where(eq(schema.riders.id, riderIds[0]));
      await db.update(schema.riders).set({ availabilityStatus: 'offline' }).where(eq(schema.riders.id, riderIds[1]));
      const first = await newOrder('cap-a');
      const second = await newOrder('cap-b', other.id);

      const results = await Promise.all([service.assignOrder(first), service.assignOrder(second)]);

      expect(results.filter((r) => r.assigned)).toHaveLength(1);
      expect((await rider(0)).currentActiveOrdersCount).toBe(1);
      const unassigned = [...(await deliveriesFor(first)), ...(await deliveriesFor(second))].filter((d) => d.status === 'unassigned');
      expect(unassigned).toHaveLength(1);
    } finally {
      await clearOrders(other.id);
      await db.delete(schema.users).where(eq(schema.users.id, other.id));
    }
  });

  it('releases capacity exactly once under simultaneous releases, and reassigns to the other rider', async () => {
    const orderId = await newOrder('release');
    await service.assignOrder(orderId);

    const results = await Promise.all(
      Array.from({ length: 6 }, () => service.releaseDelivery({ orderId, riderId: riderIds[0], reason: 'breakdown', reassign: false })),
    );

    expect(results.filter((r) => r.released)).toHaveLength(1);
    expect((await rider(0)).currentActiveOrdersCount).toBe(0);
    const next = await service.assignOrder(orderId);
    expect(next.riderId).toBe(riderIds[1]); // the rider who gave it up is excluded
    expect((await rider(1)).currentActiveOrdersCount).toBe(1);
  });

  it('dispatch and release racing on one order never deadlock and keep the counters consistent', async () => {
    const orderId = await newOrder('race');
    await service.assignOrder(orderId);

    const settled = await Promise.allSettled([
      service.releaseDelivery({ orderId, riderId: riderIds[0], reason: 'race', reassign: false }),
      service.assignOrder(orderId),
      service.assignOrder(orderId),
      service.releaseDelivery({ orderId, reason: 'race-2', reassign: false }),
    ]);

    expect(settled.filter((r) => r.status === 'rejected' && /deadlock/i.test(String((r as PromiseRejectedResult).reason?.message)))).toHaveLength(0);
    const [delivery] = await deliveriesFor(orderId);
    const counts = [(await rider(0)).currentActiveOrdersCount, (await rider(1)).currentActiveOrdersCount];
    // Capacity equals what is actually held: one slot for the holder, none for anyone else.
    const expected = riderIds.map((id) => (delivery.riderId === id ? 1 : 0));
    expect(counts).toEqual(expected);
  });

  describe('recovery: assignment, release, cancellation, completion and the worker together', () => {
    let offers: RiderOffersService;
    let worker: OfferExpirationWorker;

    beforeAll(() => {
      const publisher = {
        publishStatusUpdated: () => undefined,
        publishStatusUpdatedToRider: () => undefined,
        publishDeliveryCompleted: () => undefined,
      };
      offers = new RiderOffersService(
        db as any,
        service,
        { notifyRider: async () => undefined, notifyCustomer: async () => undefined, notifyCustomerForOrder: async () => undefined } as any,
        { get: () => undefined } as any,
        publisher as any,
        {} as any,
        { recordDeliveryEarning: async () => ({}) } as any,
        { consumeRestaurantDeliveryCredit: async () => ({}), getActiveSettings: async () => null } as any,
      );
      worker = new OfferExpirationWorker(db as any, service, {} as any);
    });

    const cancel = (orderId: string) =>
      db.transaction(async (tx) => {
        const [cancelled] = await tx
          .update(schema.orders)
          .set({ status: 'cancelled' })
          .where(and(eq(schema.orders.id, orderId), inArray(schema.orders.status, ['confirmed', 'preparing', 'ready_for_pickup'])))
          .returning();
        if (cancelled) await offers.cleanupDeliveryForCancelledOrder(orderId, null, 'test cancel', tx);
      });

    const allowRetryNow = (orderId: string) =>
      db.update(schema.deliveries).set({ lastDispatchAttemptAt: null }).where(eq(schema.deliveries.orderId, orderId));

    /** Every rider's counter equals the deliveries they actually hold. */
    const expectConsistentCapacity = async () => {
      for (const [index, id] of riderIds.entries()) {
        const held = (await db.select().from(schema.deliveries).where(eq(schema.deliveries.riderId, id))).filter((d) =>
          ['accepted', 'at_restaurant', 'picked_up', 'arrived_customer'].includes(d.status),
        ).length;
        expect((await rider(index)).currentActiveOrdersCount).toBe(held);
      }
    };

    it.each([false, true])('the worker never hands an order back to a rider who gave it up (relaxed dev: %s)', async (relaxed) => {
      const previous = { env: process.env.NODE_ENV, flag: process.env.DEV_RELAXED_DISPATCH };
      if (relaxed) Object.assign(process.env, { NODE_ENV: 'development', DEV_RELAXED_DISPATCH: 'true' });
      try {
        await db.update(schema.riders).set({ availabilityStatus: 'offline' }).where(eq(schema.riders.id, riderIds[1]));
        const orderId = await newOrder(`back-${relaxed}`);
        await service.assignOrder(orderId);
        await service.releaseDelivery({ orderId, riderId: riderIds[0], reason: 'breakdown', reassign: false });

        for (let i = 0; i < 3; i += 1) {
          await allowRetryNow(orderId);
          await worker.processUnassignedDeliveries();
        }
        expect((await deliveriesFor(orderId))[0]).toMatchObject({ status: 'unassigned', riderId: null });

        await db.update(schema.riders).set({ availabilityStatus: 'available' }).where(eq(schema.riders.id, riderIds[1]));
        await allowRetryNow(orderId);
        await worker.processUnassignedDeliveries();
        expect((await deliveriesFor(orderId))[0]).toMatchObject({ status: 'accepted', riderId: riderIds[1] });
        await expectConsistentCapacity();
      } finally {
        process.env.NODE_ENV = previous.env;
        if (previous.flag === undefined) delete process.env.DEV_RELAXED_DISPATCH;
        else process.env.DEV_RELAXED_DISPATCH = previous.flag;
      }
    });

    it('stays consistent when dispatch, release, cancel and the worker collide (several rounds)', async () => {
      for (let round = 0; round < 5; round += 1) {
        await clearOrders(customerId);
        await db.update(schema.riders).set({ currentActiveOrdersCount: 0, availabilityStatus: 'available' }).where(inArray(schema.riders.id, riderIds));
        const orderId = await newOrder(`mix-${round}`);
        await service.assignOrder(orderId);

        const operations = [
          () => service.releaseDelivery({ orderId, riderId: riderIds[0], reason: 'mix' }),
          () => service.assignOrder(orderId),
          () => cancel(orderId),
          () => worker.processUnassignedDeliveries(),
          () => worker.processUnresponsiveRiders(),
        ];
        const settled = await Promise.allSettled([...operations.slice(round), ...operations.slice(0, round)].map((op) => op()));
        await new Promise((resolve) => setTimeout(resolve, 300)); // the release's follow-up reassignment

        const reasons = settled.flatMap((r) => (r.status === 'rejected' ? [String(r.reason?.cause?.message ?? r.reason?.message)] : []));
        expect(reasons.filter((m) => /deadlock/i.test(m))).toEqual([]);
        const [order] = await db.select().from(schema.orders).where(eq(schema.orders.id, orderId));
        expect(order.status).toBe('cancelled');
        const [delivery] = await deliveriesFor(orderId);
        expect(delivery.status).toBe('cancelled');
        await expectConsistentCapacity();
      }
    });

    it('completion racing release and the worker frees the slot exactly once and keeps the rider', async () => {
      const orderId = await newOrder('complete');
      await service.assignOrder(orderId);
      await db.update(schema.orders).set({ status: 'ready_for_pickup' }).where(eq(schema.orders.id, orderId));
      await offers.confirmArrival(riderUserIds[0], orderId);
      await offers.confirmPickup(riderUserIds[0], orderId);
      await offers.confirmArrivedCustomer(riderUserIds[0], orderId);

      const settled = await Promise.allSettled([
        offers.completeDelivery(riderUserIds[0], orderId),
        service.releaseDelivery({ orderId, riderId: riderIds[0], reason: 'late' }),
        worker.processUnresponsiveRiders(),
        offers.confirmDeliveryByCustomer(customerId, orderId),
      ]);

      expect(settled[0].status).toBe('fulfilled');
      expect(settled[1].status).toBe('rejected'); // never released after pickup
      expect((await deliveriesFor(orderId))[0]).toMatchObject({ status: 'completed', riderId: riderIds[0] });
      await expectConsistentCapacity();
    });

    it('flags a silent picked-up delivery for support without changing it', async () => {
      const orderId = await newOrder('silent');
      await service.assignOrder(orderId);
      await db.update(schema.orders).set({ status: 'ready_for_pickup' }).where(eq(schema.orders.id, orderId));
      await offers.confirmArrival(riderUserIds[0], orderId);
      await offers.confirmPickup(riderUserIds[0], orderId);
      const dashboard = new AdminDashboardService(db as any);

      expect((await dashboard.getStaleTrackingDeliveries()).items.filter((i) => i.orderId === orderId)).toEqual([]);

      const silentSince = new Date(Date.now() - 25 * 60_000);
      await db.update(schema.riderLocations).set({ updatedAt: silentSince }).where(eq(schema.riderLocations.riderId, riderIds[0]));
      await worker.processUnresponsiveRiders();

      const item = (await dashboard.getStaleTrackingDeliveries()).items.find((i) => i.orderId === orderId)!;
      expect(item).toMatchObject({ deliveryStatus: 'picked_up' });
      expect(item.minutesSilent).toBeGreaterThanOrEqual(24);
      expect(new Date(item.lastLocationAt!).getTime()).toBeCloseTo(silentSince.getTime(), -3);
      expect((await deliveriesFor(orderId))[0]).toMatchObject({ status: 'picked_up', riderId: riderIds[0] });
    });
  });
});
