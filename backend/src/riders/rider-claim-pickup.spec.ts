import 'reflect-metadata';
import { ConflictException, ForbiddenException } from '@nestjs/common';
import { RiderOffersService } from './rider-offers.service';
import * as schema from '../database/schema';

/**
 * Regression tests for a state-critical rider path:
 *  - confirmPickup must only move a ready_for_pickup order, atomically, for the assigned rider.
 * The fake transaction records every write so the tests can assert what did (not) happen.
 */
describe('RiderOffersService pickup guards', () => {
  type Rows = { riders?: any[]; orders?: any[]; deliveries?: any[]; outlets?: any[] };
  type WriteLog = Array<{ op: 'update' | 'insert'; table: unknown; values: any }>;

  const baseRider = {
    id: 'rider-1',
    userId: 'user-1',
    verificationStatus: 'approved',
    suspensionReason: null,
    currentActiveOrdersCount: 1,
    maxActiveOrders: 2,
    availabilityStatus: 'available',
  };
  const baseOrder = {
    id: 'order-1',
    orderNumber: 'F24-1',
    status: 'ready_for_pickup',
    customerId: 'cust-1',
    outletId: 'outlet-1',
  };
  const baseDelivery = {
    id: 'delivery-1',
    orderId: 'order-1',
    riderId: 'rider-1',
    status: 'at_restaurant',
    assignedAt: new Date('2026-12-01T10:00:00Z'),
  };

  function setup(rows: Rows, opts: { orderCasRows?: any[]; deliveryUpdateRows?: any[]; commitFails?: boolean } = {}) {
    const writes: WriteLog = [];
    const tableRows = (table: unknown): any[] => {
      if (table === schema.riders) return rows.riders ?? [];
      if (table === schema.orders) return rows.orders ?? [];
      if (table === schema.deliveries) return rows.deliveries ?? [];
      if (table === schema.restaurantOutlets) return rows.outlets ?? [{ id: 'outlet-1' }];
      return [];
    };
    const tx: any = {
      select: () => ({
        from: (table: unknown) => {
          const data = tableRows(table);
          const chain: any = {
            where: () => chain,
            for: async () => data,
            then: (resolve: any, reject: any) => Promise.resolve(data).then(resolve, reject),
          };
          return chain;
        },
      }),
      update: (table: unknown) => ({
        set: (values: any) => {
          writes.push({ op: 'update', table, values });
          return {
            where: () => {
              let result: any[] = [{}];
              if (table === schema.orders) result = opts.orderCasRows ?? [{ id: 'order-1' }];
              if (table === schema.deliveries) {
                result = opts.deliveryUpdateRows ?? [{ ...(rows.deliveries?.[0] ?? {}), ...values }];
              }
              const promise: any = Promise.resolve(result);
              promise.returning = async () => result;
              return promise;
            },
          };
        },
      }),
      insert: (table: unknown) => ({
        values: (values: any) => {
          writes.push({ op: 'insert', table, values });
          const promise: any = Promise.resolve([]);
          promise.returning = async () => [{ id: 'delivery-new', ...values }];
          return promise;
        },
      }),
    };
    const db: any = {
      query: { riders: { findFirst: jest.fn().mockResolvedValue((rows.riders ?? [])[0]) } },
      transaction: jest.fn(async (callback: (t: any) => Promise<unknown>) => {
        const result = await callback(tx);
        if (opts.commitFails) throw new Error('Simulated commit failure');
        return result;
      }),
    };
    const trackingPublisher = { publishStatusUpdated: jest.fn() };
    const notificationService = {
      notifyCustomer: jest.fn().mockResolvedValue(true),
      notifyOutletStaff: jest.fn().mockResolvedValue(true),
      notifyCustomerForOrder: jest.fn().mockResolvedValue(undefined),
    };
    const service = new RiderOffersService(
      db,
      {} as any,
      notificationService as any,
      { get: jest.fn() } as any,
      trackingPublisher as any,
      {} as any,
      {} as any,
      { getActiveSettings: jest.fn().mockResolvedValue(null) } as any,
    );
    const updatesTo = (table: unknown) => writes.filter((w) => w.op === 'update' && w.table === table);
    return { service, writes, trackingPublisher, notificationService, updatesTo };
  }

  describe('confirmPickup guards', () => {
    it('moves a ready_for_pickup order to out_for_delivery and records the real previous status', async () => {
      const { service, writes, updatesTo, trackingPublisher } = setup({
        riders: [baseRider],
        orders: [baseOrder],
        deliveries: [baseDelivery],
      });

      const result = await service.confirmPickup('user-1', 'order-1');

      expect(result.status).toBe('picked_up');
      expect(updatesTo(schema.orders)[0].values.status).toBe('out_for_delivery');
      expect(updatesTo(schema.deliveries)[0].values.status).toBe('picked_up');
      const history = writes.find((w) => w.op === 'insert' && w.table === schema.orderStatusHistory)!;
      expect(history.values).toMatchObject({
        previousStatus: 'ready_for_pickup',
        newStatus: 'out_for_delivery',
        changedByUserId: 'user-1',
      });
      expect(trackingPublisher.publishStatusUpdated).toHaveBeenCalledTimes(1);
    });

    it.each(['confirmed', 'preparing'])(
      'refuses pickup while the kitchen order is still %s, with no writes or events',
      async (status) => {
        const { service, writes, trackingPublisher, notificationService } = setup({
          riders: [baseRider],
          orders: [{ ...baseOrder, status }],
          deliveries: [baseDelivery],
        });

        await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow(/not marked this order ready/);
        expect(writes).toEqual([]);
        expect(trackingPublisher.publishStatusUpdated).not.toHaveBeenCalled();
        expect(notificationService.notifyCustomerForOrder).not.toHaveBeenCalled();
      },
    );

    it.each(['cancelled', 'rejected', 'out_for_delivery', 'delivered', 'placed'])(
      'refuses pickup for an order in status %s',
      async (status) => {
        const { service, writes } = setup({
          riders: [baseRider],
          orders: [{ ...baseOrder, status }],
          deliveries: [baseDelivery],
        });

        await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow(ConflictException);
        expect(writes).toEqual([]);
      },
    );

    it("refuses another rider's delivery without writing anything", async () => {
      const { service, writes, trackingPublisher } = setup({
        riders: [baseRider],
        orders: [baseOrder],
        deliveries: [{ ...baseDelivery, riderId: 'rider-other' }],
      });

      await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow(ForbiddenException);
      expect(writes).toEqual([]);
      expect(trackingPublisher.publishStatusUpdated).not.toHaveBeenCalled();
    });

    it('refuses pickup unless the rider has arrived at the restaurant', async () => {
      const { service, writes } = setup({
        riders: [baseRider],
        orders: [baseOrder],
        deliveries: [{ ...baseDelivery, status: 'accepted' }],
      });

      await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow(/Must be 'at_restaurant'/);
      expect(writes).toEqual([]);
    });

    it('does not advance the delivery when the order compare-and-set loses a race', async () => {
      const { service, updatesTo, trackingPublisher } = setup(
        { riders: [baseRider], orders: [baseOrder], deliveries: [baseDelivery] },
        { orderCasRows: [] },
      );

      await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow(ConflictException);
      expect(updatesTo(schema.deliveries)).toHaveLength(0);
      expect(trackingPublisher.publishStatusUpdated).not.toHaveBeenCalled();
    });

    it('emits no events if the pickup transaction fails to commit', async () => {
      const { service, trackingPublisher, notificationService } = setup(
        { riders: [baseRider], orders: [baseOrder], deliveries: [baseDelivery] },
        { commitFails: true },
      );

      await expect(service.confirmPickup('user-1', 'order-1')).rejects.toThrow('Simulated commit failure');
      expect(trackingPublisher.publishStatusUpdated).not.toHaveBeenCalled();
      expect(notificationService.notifyCustomerForOrder).not.toHaveBeenCalled();
    });
  });
});
