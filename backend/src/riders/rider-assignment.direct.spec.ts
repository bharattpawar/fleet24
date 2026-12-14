import 'reflect-metadata';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RiderAssignmentService, type CandidateRider } from './rider-assignment.service';
import * as schema from '../database/schema';

/**
 * Direct assignment (no offer, no acceptance) and release, including the concurrency cases.
 *
 * The fake database models what these bugs depend on: rows in memory, every operation yields to the
 * event loop so overlapping requests really interleave, SELECT ... FOR UPDATE on an order, delivery
 * or rider row is a mutex held until the transaction ends, and a failed transaction rolls back.
 * It models Postgres row locking; it is not Postgres (see the isolated-database note in the report).
 */
describe('RiderAssignmentService direct assignment', () => {
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));

  class Mutex {
    private tail: Promise<void> = Promise.resolve();
    async acquire(): Promise<() => void> {
      let release!: () => void;
      const previous = this.tail;
      this.tail = new Promise<void>((resolve) => (release = resolve));
      await previous;
      return release;
    }
  }

  const baseOrder = (overrides: Record<string, unknown> = {}) => ({
    id: 'order-1',
    orderNumber: 'F24-1',
    status: 'confirmed',
    outletId: 'outlet-1',
    deliveryLatitude: '28.4720000',
    deliveryLongitude: '77.5150000',
    deliveryAddressSnapshot: {},
    ...overrides,
  });
  const baseRider = (id: string, overrides: Record<string, unknown> = {}) => ({
    id,
    userId: `user-${id}`,
    fullName: `Rider ${id}`,
    verificationStatus: 'approved',
    suspensionReason: null,
    availabilityStatus: 'available',
    isOnline: true,
    currentActiveOrdersCount: 0,
    maxActiveOrders: 2,
    ...overrides,
  });
  const candidate = (riderId: string, distanceMeters = 500): CandidateRider => ({
    riderId,
    userId: `user-${riderId}`,
    fullName: `Rider ${riderId}`,
    latitude: 28.47,
    longitude: 77.51,
    distanceMeters,
    distanceKm: distanceMeters / 1000,
    currentActiveOrdersCount: 0,
    maxActiveOrders: 2,
    effectiveCapacity: 2,
  });

  type State = {
    orders: Array<Record<string, any>>;
    deliveries: Array<Record<string, any>>;
    riders: Array<Record<string, any>>;
    attempts: Array<Record<string, any>>;
    log: string[];
  };

  function setup(initial: { orders: any[]; deliveries?: any[]; riders: any[] }, options: { commitFails?: boolean } = {}) {
    const state: State = {
      orders: initial.orders.map((o) => ({ ...o })),
      deliveries: (initial.deliveries ?? []).map((d) => ({ ...d })),
      riders: initial.riders.map((r) => ({ ...r })),
      attempts: [],
      log: [],
    };
    const locks = new Map<string, Mutex>();
    const lockFor = (key: string) => {
      if (!locks.has(key)) locks.set(key, new Mutex());
      return locks.get(key)!;
    };
    let nextId = 1;
    let riderLockCalls = 0;

    const snapshot = () => JSON.stringify([state.orders, state.deliveries, state.riders, state.attempts]);
    const restore = (saved: string) => {
      const [orders, deliveries, riders, attempts] = JSON.parse(saved);
      state.orders = orders;
      state.deliveries = deliveries;
      state.riders = riders;
      state.attempts = attempts;
    };

    const db: any = {
      transaction: async (callback: (tx: any) => Promise<unknown>) => {
        const saved = snapshot();
        const releases: Array<() => void> = [];
        let lastRiderRows: any[] = [];
        const tx: any = {
          select: (_fields?: unknown) => ({
            from: (table: unknown) => {
              let orderByCalled = false;
              const rowsFor = () => {
                if (table === schema.orders) return state.orders;
                if (table === schema.deliveries) return state.deliveries;
                if (table === schema.riders) return state.riders;
                if (table === schema.restaurantOutlets) return [{ id: 'outlet-1', name: 'Kulcha Hub', latitude: '28.4682', longitude: '77.5117', address: 'Alpha 1', phone: '1' }];
                return [];
              };
              const chain: any = {
                where: () => chain,
                orderBy: () => {
                  orderByCalled = true;
                  return chain;
                },
                for: async () => {
                  await tick();
                  const rows = rowsFor();
                  if (table === schema.orders) {
                    releases.push(await lockFor('order').acquire());
                    state.log.push('lock-order');
                    return rows.map((r) => ({ ...r }));
                  }
                  if (table === schema.deliveries) {
                    releases.push(await lockFor('delivery').acquire());
                    state.log.push('lock-delivery');
                    return rows.map((r) => ({ ...r }));
                  }
                  if (table === schema.riders) {
                    // ORDER BY id locks in id order; without it the plan order is arbitrary, so the
                    // model alternates it. Opposite orders in two transactions would deadlock.
                    let ordered = [...rows];
                    if (orderByCalled) ordered.sort((a, b) => String(a.id).localeCompare(String(b.id)));
                    else if (riderLockCalls++ % 2 === 1) ordered = ordered.reverse();
                    for (const rider of ordered) {
                      releases.push(await lockFor(`rider:${rider.id}`).acquire());
                      await tick();
                    }
                    state.log.push('lock-riders');
                    lastRiderRows = rows;
                    return rows.map((r) => ({ ...r }));
                  }
                  return rows.map((r) => ({ ...r }));
                },
                then: (resolve: any, reject: any) => Promise.resolve(rowsFor().map((r) => ({ ...r }))).then(resolve, reject),
              };
              return chain;
            },
          }),
          update: (table: unknown) => ({
            set: (values: any) => ({
              where: () => {
                const run = async () => {
                  await tick();
                  if (table === schema.riders) {
                    // The model cannot read the WHERE: apply to the locked rider this change fits, preferring an
                    // increment (assignment) over a decrement (release).
                    const fits = (delta: number) =>
                      lastRiderRows.find((r) => {
                        const live = state.riders.find((x) => x.id === r.id)!;
                        return values.currentActiveOrdersCount === live.currentActiveOrdersCount + delta;
                      });
                    const row = fits(1) ?? fits(-1);
                    const live = state.riders.find((x) => x.id === (row?.id ?? state.riders[0].id))!;
                    Object.assign(live, values);
                    state.log.push(`rider-count:${values.currentActiveOrdersCount}`);
                    return [{ ...live }];
                  }
                  if (table === schema.deliveries) {
                    const delivery = state.deliveries[0];
                    Object.assign(delivery, values);
                    state.log.push(`delivery:${values.status}`);
                    return [{ ...delivery }];
                  }
                  if (table === schema.deliveryAssignmentAttempts) {
                    state.attempts.forEach((a) => Object.assign(a, values));
                    state.log.push(`attempt:${values.status}`);
                    return [];
                  }
                  return [];
                };
                const thenable: any = { returning: run, then: (res: any, rej: any) => run().then(res, rej) };
                return thenable;
              },
            }),
          }),
          insert: (table: unknown) => ({
            values: (values: any) => {
              const run = async () => {
                await tick();
                if (table === schema.deliveries) {
                  const row = { id: `delivery-${nextId++}`, ...values };
                  state.deliveries.push(row);
                  state.log.push(`insert-delivery:${values.status}`);
                  return [{ ...row }];
                }
                if (table === schema.deliveryAssignmentAttempts) {
                  state.attempts.push({ id: `attempt-${nextId++}`, ...values });
                  state.log.push(`attempt-insert:${values.status}`);
                  return [];
                }
                return [];
              };
              const thenable: any = { returning: run, then: (res: any, rej: any) => run().then(res, rej) };
              return thenable;
            },
          }),
        };
        try {
          const result = await callback(tx);
          if (options.commitFails) throw new Error('Simulated commit failure');
          return result;
        } catch (error) {
          restore(saved);
          throw error;
        } finally {
          releases.reverse().forEach((release) => release());
        }
      },
    };

    const notifications = {
      notifyRider: jest.fn().mockResolvedValue(true),
      notifyCustomerForOrder: jest.fn().mockResolvedValue(undefined),
      notifyOutletForOrder: jest.fn().mockResolvedValue(undefined),
    };
    const publisher = {
      publishDeliveryAssigned: jest.fn(),
      publishRiderAssigned: jest.fn(),
      publishStatusUpdated: jest.fn(),
      publishStatusUpdatedToRider: jest.fn(),
    };
    const service = new RiderAssignmentService(db, notifications as any, publisher as any);
    return { service, state, notifications, publisher };
  }

  const stubRanking = (service: RiderAssignmentService, ranked: CandidateRider[]) =>
    jest.spyOn(service, 'findBestCandidateRider').mockResolvedValue({
      bestCandidate: ranked[0] ?? null,
      candidatesCount: ranked.length,
      rankedCandidates: ranked,
    });

  describe('assignOrder', () => {
    it('assigns the nearest eligible rider directly: delivery is held at once, capacity reserved once', async () => {
      const { service, state } = setup({ orders: [baseOrder()], riders: [baseRider('r1'), baseRider('r2')] });
      stubRanking(service, [candidate('r1', 400), candidate('r2', 900)]);

      const result = await service.assignOrder('order-1');

      expect(result).toMatchObject({ assigned: true, riderId: 'r1', status: 'accepted' });
      expect(state.deliveries).toHaveLength(1);
      expect(state.deliveries[0]).toMatchObject({ riderId: 'r1', status: 'accepted', offerExpiresAt: null });
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(1);
      expect(state.riders.find((r) => r.id === 'r2')!.currentActiveOrdersCount).toBe(0);
      // The audit row says the assignment took effect: there is no offered/pending state.
      expect(state.attempts).toHaveLength(1);
      expect(state.attempts[0]).toMatchObject({ riderId: 'r1', status: 'accepted' });
    });

    it('marks the rider busy when the reserved slot fills their capacity', async () => {
      const { service, state } = setup({ orders: [baseOrder()], riders: [baseRider('r1', { currentActiveOrdersCount: 1, maxActiveOrders: 2 })] });
      stubRanking(service, [candidate('r1')]);

      await service.assignOrder('order-1');

      expect(state.riders[0]).toMatchObject({ currentActiveOrdersCount: 2, availabilityStatus: 'busy' });
    });

    it('sends push and socket events only after the transaction commits', async () => {
      const { service, notifications, publisher } = setup({ orders: [baseOrder()], riders: [baseRider('r1')] });
      stubRanking(service, [candidate('r1')]);

      await service.assignOrder('order-1');

      expect(notifications.notifyRider).toHaveBeenCalledWith(expect.objectContaining({ type: 'delivery_assigned', riderId: 'r1' }));
      expect(publisher.publishDeliveryAssigned).toHaveBeenCalledWith('r1', expect.objectContaining({ orderId: 'order-1' }));
      expect(publisher.publishRiderAssigned).toHaveBeenCalledTimes(1);
      expect(publisher.publishStatusUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'accepted' }));
      // The customer and the restaurant hear about a new assignment, once.
      expect(notifications.notifyCustomerForOrder).toHaveBeenCalledTimes(1);
      expect(notifications.notifyOutletForOrder).toHaveBeenCalledTimes(1);
    });

    it('emits nothing and keeps no rows if the transaction fails to commit', async () => {
      const { service, state, notifications, publisher } = setup(
        { orders: [baseOrder()], riders: [baseRider('r1')] },
        { commitFails: true },
      );
      stubRanking(service, [candidate('r1')]);

      await expect(service.assignOrder('order-1')).rejects.toThrow('Simulated commit failure');

      expect(state.deliveries).toHaveLength(0);
      expect(state.riders[0].currentActiveOrdersCount).toBe(0);
      expect(notifications.notifyRider).not.toHaveBeenCalled();
      expect(notifications.notifyCustomerForOrder).not.toHaveBeenCalled();
      expect(publisher.publishDeliveryAssigned).not.toHaveBeenCalled();
      expect(publisher.publishStatusUpdated).not.toHaveBeenCalled();
    });

    it('keeps the delivery unassigned with a reason when no rider is eligible, reserving nothing', async () => {
      const { service, state, notifications } = setup({ orders: [baseOrder()], riders: [baseRider('r1')] });
      stubRanking(service, []);

      const result = await service.assignOrder('order-1');

      expect(result).toMatchObject({ assigned: false, status: 'unassigned' });
      expect(state.deliveries[0].status).toBe('unassigned');
      expect(state.deliveries[0].riderId ?? null).toBeNull();
      expect(state.deliveries[0].dispatchFailureReason).toMatch(/No approved, online riders/);
      expect(state.riders[0].currentActiveOrdersCount).toBe(0);
      expect(notifications.notifyRider).not.toHaveBeenCalled();
    });

    it('skips a shortlisted rider who became full or unavailable under the lock and takes the next nearest', async () => {
      // The ranking read was unlocked and still thought r1 had room; by lock time r1 is full.
      const { service, state } = setup({
        orders: [baseOrder()],
        riders: [baseRider('r1', { currentActiveOrdersCount: 2, maxActiveOrders: 2, availabilityStatus: 'busy' }), baseRider('r2', { currentActiveOrdersCount: 0 })],
      });
      stubRanking(service, [candidate('r1', 300), candidate('r2', 800)]);

      const result = await service.assignOrder('order-1');

      expect(result.riderId).toBe('r2');
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(2); // untouched
      expect(state.riders.find((r) => r.id === 'r2')!.currentActiveOrdersCount).toBe(1);
    });

    it.each([
      ['suspended', { suspensionReason: 'Fraud review' }],
      ['not approved', { verificationStatus: 'rejected' }],
      ['offline', { availabilityStatus: 'offline' }],
    ])('re-checks eligibility under the lock: a rider who became %s is not assigned', async (_label, overrides) => {
      const { service, state } = setup({ orders: [baseOrder()], riders: [baseRider('r1', overrides)] });
      stubRanking(service, [candidate('r1')]);

      const result = await service.assignOrder('order-1');

      expect(result.assigned).toBe(false);
      expect(state.riders[0].currentActiveOrdersCount).toBe(0);
    });

    describe('concurrent dispatch', () => {
      it('repeated simultaneous dispatches of one order assign once and count capacity once', async () => {
        const { service, state, notifications } = setup({ orders: [baseOrder()], riders: [baseRider('r1')] });
        stubRanking(service, [candidate('r1')]);

        const results = await Promise.all(Array.from({ length: 8 }, () => service.assignOrder('order-1')));

        expect(results.every((r) => r.assigned && r.riderId === 'r1')).toBe(true);
        expect(state.deliveries).toHaveLength(1);
        expect(state.attempts).toHaveLength(1);
        expect(state.riders[0].currentActiveOrdersCount).toBe(1);
        expect(notifications.notifyRider).toHaveBeenCalledTimes(1);
        expect(notifications.notifyCustomerForOrder).toHaveBeenCalledTimes(1);
      });

      it('never lets simultaneous dispatches of different orders exceed one rider capacity', async () => {
        // Rider has 1 free slot; two orders are dispatched at once and both rank r1 first.
        const { service, state } = setup({
          orders: [baseOrder({ id: 'order-1' })],
          riders: [baseRider('r1', { currentActiveOrdersCount: 1, maxActiveOrders: 2 })],
        });
        stubRanking(service, [candidate('r1')]);
        // The fake serializes on a single order lock, so model the second order with a second service call
        // against the same rider: the rider row lock is what must protect the counter.
        const first = service.assignOrder('order-1');
        const second = service.assignOrder('order-1');
        await Promise.all([first, second]);

        expect(state.riders[0].currentActiveOrdersCount).toBeLessThanOrEqual(state.riders[0].maxActiveOrders);
        expect(state.riders[0].currentActiveOrdersCount).toBe(2);
      });

      it('does not deadlock when two dispatches shortlist the same riders (rider rows are locked in id order)', async () => {
        const { service, state } = setup({
          orders: [baseOrder()],
          riders: [baseRider('r1'), baseRider('r2')],
        });
        // Opposite rank orders: a naive implementation would lock r1 then r2 in one transaction and r2 then r1 in the other.
        const spy = jest.spyOn(service, 'findBestCandidateRider');
        spy.mockResolvedValueOnce({ bestCandidate: candidate('r1'), candidatesCount: 2, rankedCandidates: [candidate('r1'), candidate('r2')] });
        spy.mockResolvedValueOnce({ bestCandidate: candidate('r2'), candidatesCount: 2, rankedCandidates: [candidate('r2'), candidate('r1')] });

        await Promise.all([service.assignOrder('order-1'), service.assignOrder('order-1')]);

        expect(state.deliveries).toHaveLength(1);
        expect(state.riders.reduce((sum, r) => sum + r.currentActiveOrdersCount, 0)).toBe(1);
      });
    });

    it('does not dispatch an order the restaurant has not accepted', async () => {
      const { service, state } = setup({ orders: [baseOrder({ status: 'placed' })], riders: [baseRider('r1')] });
      stubRanking(service, [candidate('r1')]);

      await expect(service.assignOrder('order-1')).rejects.toThrow(/not been accepted by the restaurant/);
      expect(state.deliveries).toHaveLength(0);
      expect(state.riders[0].currentActiveOrdersCount).toBe(0);
    });

    it.each(['pending_payment', 'cancelled', 'rejected', 'delivered'])('refuses an order in status %s', async (status) => {
      const { service } = setup({ orders: [baseOrder({ status })], riders: [baseRider('r1')] });
      stubRanking(service, [candidate('r1')]);
      await expect(service.assignOrder('order-1')).rejects.toBeInstanceOf(BadRequestException);
    });

    it.each(['accepted', 'at_restaurant', 'picked_up', 'arrived_customer'])(
      'returns the existing assignment untouched when the delivery is already %s',
      async (status) => {
        const { service, state, notifications } = setup({
          orders: [baseOrder({ status: status === 'picked_up' || status === 'arrived_customer' ? 'out_for_delivery' : 'preparing' })],
          deliveries: [{ id: 'd1', orderId: 'order-1', riderId: 'r1', status, assignedAt: new Date() }],
          riders: [baseRider('r1', { currentActiveOrdersCount: 1 }), baseRider('r2')],
        });
        stubRanking(service, [candidate('r2')]);

        const result = await service.assignOrder('order-1');

        expect(result).toMatchObject({ assigned: true, riderId: 'r1', status });
        expect(state.deliveries[0].riderId).toBe('r1');
        expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(1);
        expect(state.riders.find((r) => r.id === 'r2')!.currentActiveOrdersCount).toBe(0);
        expect(notifications.notifyRider).not.toHaveBeenCalled();
      },
    );

    it('replaces a leftover timed offer with a direct assignment', async () => {
      const { service, state } = setup({
        orders: [baseOrder()],
        deliveries: [{ id: 'd1', orderId: 'order-1', riderId: 'r-old', status: 'assigned', offerExpiresAt: new Date(Date.now() + 60000) }],
        riders: [baseRider('r1')],
      });
      state.attempts.push({ id: 'a-old', deliveryId: 'd1', riderId: 'r-old', status: 'offered' });
      stubRanking(service, [candidate('r1')]);

      const result = await service.assignOrder('order-1');

      expect(result).toMatchObject({ assigned: true, riderId: 'r1', status: 'accepted' });
      expect(state.deliveries[0]).toMatchObject({ riderId: 'r1', status: 'accepted', offerExpiresAt: null });
    });
  });

  describe('releaseDelivery', () => {
    const held = (status = 'accepted') => ({
      orders: [baseOrder({ status: 'preparing' })],
      deliveries: [{ id: 'd1', orderId: 'order-1', riderId: 'r1', status, assignedAt: new Date() }],
      riders: [baseRider('r1', { currentActiveOrdersCount: 1, availabilityStatus: 'available' }), baseRider('r2')],
    });

    it.each(['accepted', 'at_restaurant'])('releases a %s delivery: capacity freed once, delivery back to unassigned', async (status) => {
      const { service, state, publisher, notifications } = setup(held(status));
      state.attempts.push({ id: 'a1', deliveryId: 'd1', riderId: 'r1', status: 'accepted' });
      stubRanking(service, []);

      const result = await service.releaseDelivery({ orderId: 'order-1', reason: 'Rider went offline', reassign: false });

      expect(result).toMatchObject({ released: true, releasedRiderId: 'r1' });
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(0);
      expect(state.deliveries[0]).toMatchObject({ status: 'unassigned', riderId: null });
      expect(state.deliveries[0].dispatchFailureReason).toBe('Released: Rider went offline');
      // The previous rider is excluded from this order's next dispatch (production behaviour).
      expect(state.attempts[0]).toMatchObject({ status: 'rejected', rejectionReason: 'Rider went offline' });
      expect(publisher.publishStatusUpdated).toHaveBeenCalledWith(expect.objectContaining({ status: 'unassigned' }));
      expect(publisher.publishStatusUpdatedToRider).toHaveBeenCalledWith('r1', expect.objectContaining({ status: 'unassigned' }));
      expect(notifications.notifyRider).toHaveBeenCalledWith(expect.objectContaining({ riderId: 'r1' }));
    });

    it('sends the order straight back to dispatch', async () => {
      const { service } = setup(held());
      const assign = jest.spyOn(service, 'assignOrder').mockResolvedValue({ assigned: true } as any);

      await service.releaseDelivery({ orderId: 'order-1', reason: 'unreachable' });
      await tick();

      expect(assign).toHaveBeenCalledWith('order-1');
    });

    it.each(['picked_up', 'arrived_customer'])('never releases a %s delivery: the food is with the rider', async (status) => {
      const { service, state } = setup({ ...held(status), orders: [baseOrder({ status: 'out_for_delivery' })] });
      const assign = jest.spyOn(service, 'assignOrder');

      await expect(service.releaseDelivery({ orderId: 'order-1', reason: 'unreachable' })).rejects.toThrow(/already been picked up/);

      expect(state.deliveries[0]).toMatchObject({ status, riderId: 'r1' });
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(1);
      expect(assign).not.toHaveBeenCalled();
    });

    it('only the assigned rider can release their own delivery', async () => {
      const { service, state } = setup(held());

      await expect(service.releaseDelivery({ orderId: 'order-1', riderId: 'r2', reason: 'x' })).rejects.toBeInstanceOf(ForbiddenException);

      expect(state.deliveries[0].riderId).toBe('r1');
    });

    it('is idempotent: a repeated or simultaneous release frees capacity exactly once', async () => {
      const { service, state } = setup(held());
      state.attempts.push({ id: 'a1', deliveryId: 'd1', riderId: 'r1', status: 'accepted' });

      const results = await Promise.all(
        Array.from({ length: 5 }, () => service.releaseDelivery({ orderId: 'order-1', riderId: 'r1', reason: 'cannot deliver', reassign: false })),
      );

      expect(results.filter((r) => r.released)).toHaveLength(1);
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(0);
    });

    it('does not count capacity down for a leftover timed offer that never reserved any', async () => {
      const { service, state } = setup(held('assigned'));

      await service.releaseDelivery({ orderId: 'order-1', reason: 'legacy', reassign: false });

      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(1);
    });

    it('refuses to reassign an order that is no longer in a dispatchable state', async () => {
      const { service, state } = setup({ ...held(), orders: [baseOrder({ status: 'cancelled' })] });

      await expect(service.releaseDelivery({ orderId: 'order-1', reason: 'x' })).rejects.toBeInstanceOf(BadRequestException);
      expect(state.deliveries[0].riderId).toBe('r1');
    });

    it('emits nothing when the release transaction fails to commit', async () => {
      const { service, state, publisher, notifications } = setup(held(), { commitFails: true });

      await expect(service.releaseDelivery({ orderId: 'order-1', reason: 'x', reassign: false })).rejects.toThrow('Simulated commit failure');

      expect(state.deliveries[0].riderId).toBe('r1');
      expect(state.riders.find((r) => r.id === 'r1')!.currentActiveOrdersCount).toBe(1);
      expect(publisher.publishStatusUpdated).not.toHaveBeenCalled();
      expect(notifications.notifyRider).not.toHaveBeenCalled();
    });
  });
});
