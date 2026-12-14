import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { RestaurantOrdersService } from './restaurant-orders.service';
import { RestaurantUpdatableStatus } from './dto/restaurant-order.dto';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import { PaymentsService } from '../payments/payments.service';
import { RiderAssignmentService } from '../riders/rider-assignment.service';
import { RiderOffersService } from '../riders/rider-offers.service';
import { NotificationService } from '../riders/notification.service';

describe('RestaurantOrdersService (Unit Tests)', () => {
  let service: RestaurantOrdersService;
  let mockDb: any;
  let mockNotificationService: { notifyCustomer: jest.Mock };

  const staffUserId = 'staff-user-1';
  const authorizedOutletId = 'outlet-1';
  const unauthorizedOutletId = 'outlet-2';
  const orderId = 'order-1';

  beforeEach(async () => {
    mockDb = {
      select: jest.fn(),
      query: {
        restaurants: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        restaurantOutlets: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        restaurantStaff: {
          findMany: jest.fn().mockResolvedValue([]),
        },
        orders: {
          findFirst: jest.fn(),
          findMany: jest.fn(),
        },
        deliveries: {
          findMany: jest.fn().mockResolvedValue([]),
        },
      },
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            returning: jest.fn(),
          }),
        }),
      }),
      insert: jest.fn().mockReturnValue({
        values: jest.fn(),
      }),
      transaction: jest.fn(async (cb) => cb(mockDb)),
    };

    const mockPaymentsService = {
      initiateOrderRefund: jest.fn().mockResolvedValue({
        id: 'refund-1',
        amount: '250.00',
        status: 'pending',
      }),
    };

    const mockRiderAssignmentService = {
      assignOrder: jest.fn().mockResolvedValue({
        assigned: true,
        orderId: 'order-1',
        orderNumber: 'FL-001',
        status: 'assigned',
        candidatesCount: 1,
      }),
    };

    mockNotificationService = {
      notifyCustomer: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RestaurantOrdersService,
        { provide: DRIZZLE_CONNECTION, useValue: mockDb },
        { provide: PaymentsService, useValue: mockPaymentsService },
        { provide: RiderAssignmentService, useValue: mockRiderAssignmentService },
        {
          provide: RiderOffersService,
          useValue: {
            cleanupDeliveryForCancelledOrder: jest.fn().mockResolvedValue({}),
          },
        },
        { provide: NotificationService, useValue: mockNotificationService },
      ],
    }).compile();

    service = module.get<RestaurantOrdersService>(RestaurantOrdersService);
  });

  describe('dispatch status on restaurant orders', () => {
    it('lists orders with a plain-language dispatch status, "searching" while no rider has accepted', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([{ outletId: authorizedOutletId }]);
      mockDb.query.orders.findMany.mockResolvedValueOnce([
        { id: 'o-1', status: 'confirmed', outletId: authorizedOutletId },
        { id: 'o-2', status: 'preparing', outletId: authorizedOutletId },
        { id: 'o-3', status: 'placed', outletId: authorizedOutletId },
      ]);
      mockDb.query.deliveries.findMany.mockResolvedValueOnce([
        { orderId: 'o-1', status: 'unassigned', rider: null },
        { orderId: 'o-2', status: 'accepted', rider: { fullName: 'Ravi' } },
      ]);

      const result: any[] = await service.listOrdersForRestaurant(staffUserId, ['restaurant_staff'], {} as any);

      expect(result.map((o) => o.dispatch.state)).toEqual(['searching', 'assigned', 'not_started']);
      expect(result[1].dispatch.riderName).toBe('Ravi');
      // One query for all orders, not one per order.
      expect(mockDb.query.deliveries.findMany).toHaveBeenCalledTimes(1);
    });

    it('returns an empty list without querying deliveries when there are no orders', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([{ outletId: authorizedOutletId }]);
      mockDb.query.orders.findMany.mockResolvedValueOnce([]);

      await expect(service.listOrdersForRestaurant(staffUserId, ['restaurant_staff'], {} as any)).resolves.toEqual([]);
      expect(mockDb.query.deliveries.findMany).not.toHaveBeenCalled();
    });
  });

  describe('Authorization Rules', () => {
    it('should throw ForbiddenException if user has no assigned active outlet', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([]);

      await expect(
        service.getAuthorizedOutletIds(staffUserId, ['restaurant_staff']),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if staff tries to access unauthorized outlet', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      await expect(
        service.getAuthorizedOutletIds(
          staffUserId,
          ['restaurant_staff'],
          unauthorizedOutletId,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('should allow admin to access any requested outlet', async () => {
      const result = await service.getAuthorizedOutletIds(
        'admin-user',
        ['admin'],
        unauthorizedOutletId,
      );
      expect(result).toEqual([unauthorizedOutletId]);
    });
  });

  describe('Order Lifecycle & Transitions', () => {
    it('1. Restaurant successfully accepts a paid (placed) order', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'placed',
      });

      mockDb.update().set().where().returning.mockResolvedValueOnce([
        {
          id: orderId,
          orderNumber: 'FL-20261030-1001',
          status: 'confirmed',
          updatedAt: new Date(),
        },
      ]);

      const result = await service.updateOrderStatus(
        staffUserId,
        ['restaurant_staff'],
        orderId,
        { status: RestaurantUpdatableStatus.CONFIRMED },
      );

      expect(result.currentStatus).toBe('confirmed');
      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('2. Restaurant rejects a paid (placed) order with reason', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'placed',
      });

      mockDb.update().set().where().returning.mockResolvedValueOnce([
        {
          id: orderId,
          orderNumber: 'FL-20261030-1001',
          status: 'rejected',
          updatedAt: new Date(),
        },
      ]);

      const result = await service.updateOrderStatus(
        staffUserId,
        ['restaurant_staff'],
        orderId,
        {
          status: RestaurantUpdatableStatus.REJECTED,
          reason: 'Kitchen out of essential ingredients',
        },
      );

      expect(result.currentStatus).toBe('rejected');
      expect(result.reason).toBe('Kitchen out of essential ingredients');
      expect(mockDb.insert).toHaveBeenCalled();
    });

    it('3. Restaurant cannot accept a pending_payment order', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'pending_payment',
      });

      await expect(
        service.updateOrderStatus(
          staffUserId,
          ['restaurant_staff'],
          orderId,
          { status: RestaurantUpdatableStatus.CONFIRMED },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('4. Unauthorized restaurant cannot access or modify another outlet order', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      // Order belongs to a different outlet
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: unauthorizedOutletId,
        status: 'placed',
      });

      await expect(
        service.updateOrderStatus(
          staffUserId,
          ['restaurant_staff'],
          orderId,
          { status: RestaurantUpdatableStatus.CONFIRMED },
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('5. Invalid status transition is rejected (e.g. placed directly to ready_for_pickup)', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'placed',
      });

      await expect(
        service.updateOrderStatus(
          staffUserId,
          ['restaurant_staff'],
          orderId,
          { status: RestaurantUpdatableStatus.READY_FOR_PICKUP },
        ),
      ).rejects.toThrow(BadRequestException);
    });

    it('6. Valid progressive transition (confirmed -> preparing -> ready_for_pickup)', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'confirmed',
      });

      mockDb.update().set().where().returning.mockResolvedValueOnce([
        {
          id: orderId,
          orderNumber: 'FL-20261030-1001',
          status: 'preparing',
          updatedAt: new Date(),
        },
      ]);

      const result = await service.updateOrderStatus(
        staffUserId,
        ['restaurant_staff'],
        orderId,
        { status: RestaurantUpdatableStatus.PREPARING },
      );

      expect(result.currentStatus).toBe('preparing');
    });

    it('7. Repeated status requests are handled safely (Idempotency)', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      // Order is already in 'confirmed'
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'confirmed',
      });

      const result = await service.updateOrderStatus(
        staffUserId,
        ['restaurant_staff'],
        orderId,
        { status: RestaurantUpdatableStatus.CONFIRMED },
      );

      expect(result.currentStatus).toBe('confirmed');
      expect(result.message).toContain('already in status');
      // Should not call db.update or insert duplicate history
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('8. Terminal statuses cannot be modified afterward', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-20261030-1001',
        outletId: authorizedOutletId,
        status: 'rejected',
      });

      await expect(
        service.updateOrderStatus(
          staffUserId,
          ['restaurant_staff'],
          orderId,
          { status: RestaurantUpdatableStatus.CONFIRMED },
        ),
      ).rejects.toThrow(BadRequestException);
    });
  });

  describe('getOrdersOverview', () => {
    it('aggregates status counts and recent orders for authorized outlet', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      // Mock aggregate query 1: status counts
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            groupBy: jest.fn().mockResolvedValueOnce([
              { status: 'placed', count: 3 },
              { status: 'confirmed', count: 2 },
              { status: 'preparing', count: 4 },
              { status: 'ready_for_pickup', count: 1 },
              { status: 'delivered', count: 12 },
            ]),
          }),
        }),
      });

      // Mock aggregate query 2: completed today count
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockResolvedValueOnce([
            { count: 5 },
          ]),
        }),
      });

      // Mock recent 5 orders query
      mockDb.query.orders.findMany.mockResolvedValueOnce([
        {
          id: 'ord-101',
          orderNumber: 'FL-20261031-101',
          status: 'placed',
          itemTotal: '450.00',
          totalPayable: '480.00',
          createdAt: new Date(),
          items: [
            { itemName: 'Paneer Butter Masala', quantity: 1 },
            { itemName: 'Garlic Naan', quantity: 2 },
          ],
          customer: { fullName: 'Aman Sharma' },
        },
      ]);

      const overview = await service.getOrdersOverview(
        staffUserId,
        ['restaurant_staff'],
        authorizedOutletId,
      );

      expect(overview).toBeDefined();
      expect(overview.outletId).toBe(authorizedOutletId);
      expect(overview.counts.newOrders).toBe(3);
      expect(overview.counts.confirmed).toBe(2);
      expect(overview.counts.preparing).toBe(4);
      expect(overview.counts.readyForPickup).toBe(1);
      expect(overview.counts.completedToday).toBe(5);
      expect(overview.recentOrders).toHaveLength(1);
      expect(overview.recentOrders[0].orderNumber).toBe('FL-20261031-101');
      expect(overview.recentOrders[0].itemCount).toBe(3);
      expect(overview.recentOrders[0].customerName).toBe('Aman Sharma');
    });

    it('rejects overview request if user is not authorized for the requested outlet', async () => {
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);

      await expect(
        service.getOrdersOverview(
          staffUserId,
          ['restaurant_staff'],
          unauthorizedOutletId,
        ),
      ).rejects.toThrow(ForbiddenException);
    });

    it('dispatches customer notification after commit and succeeds even when push delivery fails', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: orderId,
        orderNumber: 'FL-555',
        customerId: 'cust-1',
        outletId: authorizedOutletId,
        status: 'confirmed',
        outlet: { id: authorizedOutletId, name: 'Spice Hub' },
      });
      mockDb.query.restaurantStaff.findMany.mockResolvedValueOnce([
        { outletId: authorizedOutletId },
      ]);
      mockDb.update.mockReturnValueOnce({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({
            returning: jest.fn().mockResolvedValue([
              { id: orderId, orderNumber: 'FL-555', status: 'preparing', updatedAt: new Date() },
            ]),
          }),
        }),
      });
      mockNotificationService.notifyCustomer.mockRejectedValueOnce(new Error('Expo timeout'));

      const res = await service.updateOrderStatus(staffUserId, ['restaurant_staff'], orderId, {
        status: RestaurantUpdatableStatus.PREPARING,
      });

      expect(res.currentStatus).toBe('preparing');
      expect(mockNotificationService.notifyCustomer).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'cust-1',
          appRole: 'customer',
          orderId,
          type: 'order_preparing',
        }),
      );
      const sentCall = mockNotificationService.notifyCustomer.mock.calls[0][0];
      expect(sentCall.data).not.toHaveProperty('deliveryOtp');
    });
  });
});
