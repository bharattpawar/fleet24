import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException, BadRequestException, ConflictException } from '@nestjs/common';
import { AdminOperationsService } from './admin-operations.service';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import { RiderAssignmentService } from '../riders/rider-assignment.service';
import { PaymentsService } from '../payments/payments.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';

describe('AdminOperationsService Unit & Transactional Flows', () => {
  let service: AdminOperationsService;
  let mockDb: any;
  let mockRiderAssignmentService: any;
  let mockPaymentsService: any;
  let mockTrackingPublisher: any;

  beforeEach(async () => {
    jest.clearAllMocks();

    mockDb = {
      select: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
      transaction: jest.fn((cb) => cb(mockDb)),
      query: {
        orders: {
          findFirst: jest.fn(),
        },
        deliveries: {
          findFirst: jest.fn(),
        },
        riderLocations: {
          findFirst: jest.fn(),
        },
        deliveryAssignmentAttempts: {
          findMany: jest.fn(),
        },
        orderStatusHistory: {
          findMany: jest.fn(),
        },
        payments: {
          findFirst: jest.fn(),
        },
      },
    };

    mockRiderAssignmentService = {
      assignOrder: jest.fn(),
    };

    mockPaymentsService = {
      initiateOrderRefund: jest.fn(),
    };

    mockTrackingPublisher = {
      publishDeliveryCancelled: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdminOperationsService,
        {
          provide: DRIZZLE_CONNECTION,
          useValue: mockDb,
        },
        {
          provide: RiderAssignmentService,
          useValue: mockRiderAssignmentService,
        },
        {
          provide: PaymentsService,
          useValue: mockPaymentsService,
        },
        {
          provide: TrackingPublisherService,
          useValue: mockTrackingPublisher,
        },
      ],
    }).compile();

    service = module.get<AdminOperationsService>(AdminOperationsService);
  });

  describe('cancelOrder', () => {
    it('throws NotFoundException when order does not exist', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.cancelOrder('admin-1', 'order-999', { reason: 'Test' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('throws BadRequestException when order is already completed and delivered', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        orderNumber: 'ORD-1',
        status: 'delivered',
      });

      await expect(
        service.cancelOrder('admin-1', 'order-1', { reason: 'Test' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('throws ConflictException if order is already cancelled', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        orderNumber: 'ORD-1',
        status: 'cancelled',
      });

      await expect(
        service.cancelOrder('admin-1', 'order-1', { reason: 'Test' }),
      ).rejects.toThrow(ConflictException);
    });

    it('cancels placed order, releases assigned rider capacity, triggers automated refund and publishes WS event', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        orderNumber: 'ORD-1',
        status: 'placed',
      });

      // Update order mock
      const updateOrderWhere = jest.fn().mockReturnValue({
        returning: jest.fn().mockResolvedValueOnce([
          {
            id: 'order-1',
            orderNumber: 'ORD-1',
            status: 'cancelled',
            cancellationReason: '[Admin: Customer requested]',
            cancelledAt: new Date(),
          },
        ]),
      });
      const updateOrderSet = jest.fn().mockReturnValue({ where: updateOrderWhere });

      // Delivery & Rider capacity query mocks
      const selectDeliveriesForUpdate = jest.fn().mockResolvedValueOnce([
        { id: 'del-1', riderId: 'rider-1', status: 'accepted' },
      ]);
      const selectDeliveriesWhere = jest.fn().mockReturnValue({ for: selectDeliveriesForUpdate });

      const selectRiderForUpdate = jest.fn().mockResolvedValueOnce([
        {
          id: 'rider-1',
          currentActiveOrdersCount: 1,
          maxActiveOrders: 2,
          isOnline: true,
          verificationStatus: 'approved',
          suspensionReason: null,
          availabilityStatus: 'busy',
        },
      ]);
      const selectRiderWhere = jest.fn().mockReturnValue({ for: selectRiderForUpdate });

      const updateRiderWhere = jest.fn().mockResolvedValueOnce([]);
      const updateRiderSet = jest.fn().mockReturnValue({ where: updateRiderWhere });

      const updateDeliveryWhere = jest.fn().mockResolvedValueOnce([]);
      const updateDeliverySet = jest.fn().mockReturnValue({ where: updateDeliveryWhere });

      mockDb.update
        .mockReturnValueOnce({ set: updateOrderSet }) // 1. Order cancel
        .mockReturnValueOnce({ set: updateRiderSet }) // 2. Rider capacity
        .mockReturnValueOnce({ set: updateDeliverySet }); // 3. Delivery cancel

      mockDb.select
        .mockReturnValueOnce({ from: jest.fn().mockReturnValue({ where: selectDeliveriesWhere }) }) // Deliveries select
        .mockReturnValueOnce({ from: jest.fn().mockReturnValue({ where: selectRiderWhere }) }); // Rider select

      mockDb.insert.mockReturnValue({ values: jest.fn().mockResolvedValue([]) });

      mockPaymentsService.initiateOrderRefund.mockResolvedValueOnce({
        refundId: 'ref-1',
        status: 'processed',
      });

      const res = await service.cancelOrder('admin-1', 'order-1', {
        reason: 'Customer requested',
      });

      expect(res.status).toBe('cancelled');
      expect(mockPaymentsService.initiateOrderRefund).toHaveBeenCalledWith(
        'order-1',
        'Admin cancellation: Customer requested',
        'admin-1',
      );
      expect(mockTrackingPublisher.publishDeliveryCancelled).toHaveBeenCalled();
    });
  });

  describe('retryDispatch', () => {
    it('delegates to canonical RiderAssignmentService and records audit log', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: 'order-1',
        status: 'placed',
      });

      mockRiderAssignmentService.assignOrder.mockResolvedValueOnce({
        assigned: true,
        orderId: 'order-1',
        riderId: 'rider-1',
        message: 'Rider assigned',
      });

      mockDb.insert.mockReturnValue({ values: jest.fn().mockResolvedValue([]) });

      const res = await service.retryDispatch('admin-1', 'order-1');
      expect(res.assigned).toBe(true);
      expect(mockRiderAssignmentService.assignOrder).toHaveBeenCalledWith('order-1');
    });
  });

  describe('getActiveDeliveries', () => {
    const buildSelectChain = (rows: any[], total: number) => {
      const dataChain: any = {
        from: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockReturnThis(),
        orderBy: jest.fn().mockReturnThis(),
        limit: jest.fn().mockReturnThis(),
        offset: jest.fn().mockResolvedValueOnce(rows),
      };
      const countChain: any = {
        from: jest.fn().mockReturnThis(),
        innerJoin: jest.fn().mockReturnThis(),
        leftJoin: jest.fn().mockReturnThis(),
        where: jest.fn().mockResolvedValueOnce([{ count: total }]),
      };
      mockDb.select
        .mockReturnValueOnce(dataChain)
        .mockReturnValueOnce(countChain);
    };

    it('maps schema rows to the canonical dispatch contract with coordinates, rider name, freshness, and age', async () => {
      const now = Date.now();
      buildSelectChain(
        [
          {
            deliveryId: 'del-1',
            deliveryStatus: 'picked_up',
            distanceMeters: '1850.00',
            assignedAt: new Date(now - 300_000),
            offerExpiresAt: null,
            pickedUpAt: new Date(now - 60_000),
            createdAt: new Date(now - 600_000),
            orderId: 'ord-1',
            orderNumber: 'F24-1001',
            orderStatus: 'out_for_delivery',
            deliveryLatitude: '28.4721000',
            deliveryLongitude: '77.4912000',
            deliveryAddressSnapshot: {
              addressLine1: 'Hostel B-12',
              city: 'Greater Noida',
              postalCode: '201310',
            },
            restaurantName: 'Awadh Kitchen',
            outletName: 'Knowledge Park II',
            outletAddress: 'Plot 18, KP II',
            outletLatitude: '28.4594000',
            outletLongitude: '77.4934000',
            riderId: 'rider-1',
            riderName: 'Rohit Verma',
            riderVehicleType: 'motorcycle',
            riderVehicleNumber: 'UP16AB1234',
            riderIsOnline: true,
            riderPhone: '+919876543210',
            riderLatitude: '28.4650000',
            riderLongitude: '77.4920000',
            riderLocationUpdatedAt: new Date(now - 20_000),
            riderLocationCapturedAt: new Date(now - 20_000),
          },
        ],
        1,
      );

      const res = await service.getActiveDeliveries({ page: 1, limit: 20 });

      expect(res.total).toBe(1);
      expect(res.data).toHaveLength(1);
      const item = res.data[0];
      expect(item.id).toBe('del-1');
      expect(item.deliveryId).toBe('del-1');
      expect(item.restaurant).toEqual({
        name: 'Awadh Kitchen',
        outletName: 'Knowledge Park II',
        address: 'Plot 18, KP II',
      });
      expect(item.restaurantLocation).toEqual({ latitude: 28.4594, longitude: 77.4934 });
      expect(item.customerLocation).toEqual({
        latitude: 28.4721,
        longitude: 77.4912,
        address: 'Hostel B-12, Greater Noida, 201310',
      });
      expect(item.rider).toMatchObject({
        id: 'rider-1',
        fullName: 'Rohit Verma',
        name: 'Rohit Verma',
        vehicleType: 'motorcycle',
      });
      expect(item.location).toMatchObject({
        latitude: 28.465,
        longitude: 77.492,
        freshness: 'fresh',
        isFresh: true,
      });
      expect(typeof item.location?.ageSeconds).toBe('number');
      expect(Number.isNaN(item.location?.ageSeconds)).toBe(false);
    });

    it('drops invalid or zero coordinates and never emits NaN for missing GPS fields', async () => {
      buildSelectChain(
        [
          {
            deliveryId: 'del-null',
            deliveryStatus: 'assigned',
            distanceMeters: null,
            assignedAt: null,
            offerExpiresAt: null,
            pickedUpAt: null,
            createdAt: new Date(),
            orderId: 'ord-null',
            orderNumber: 'F24-1002',
            orderStatus: 'preparing',
            deliveryLatitude: '0',
            deliveryLongitude: '0',
            deliveryAddressSnapshot: null,
            restaurantName: 'Biryani House',
            outletName: 'Main',
            outletAddress: null,
            outletLatitude: 'not-a-number',
            outletLongitude: '77.5',
            riderId: 'rider-2',
            riderName: null,
            riderVehicleType: 'scooter',
            riderVehicleNumber: null,
            riderIsOnline: true,
            riderPhone: '+919999999999',
            riderLatitude: null,
            riderLongitude: null,
            riderLocationUpdatedAt: null,
            riderLocationCapturedAt: null,
          },
          {
            deliveryId: 'del-bad-ts',
            deliveryStatus: 'accepted',
            distanceMeters: null,
            assignedAt: null,
            offerExpiresAt: null,
            pickedUpAt: null,
            createdAt: new Date(),
            orderId: 'ord-bad-ts',
            orderNumber: 'F24-1003',
            orderStatus: 'preparing',
            deliveryLatitude: '28.47',
            deliveryLongitude: '77.50',
            deliveryAddressSnapshot: { formattedAddress: 'Alpha 1, Greater Noida' },
            restaurantName: 'Biryani House',
            outletName: 'Main',
            outletAddress: 'Alpha 1',
            outletLatitude: '28.46',
            outletLongitude: '77.49',
            riderId: 'rider-3',
            riderName: 'Amit',
            riderVehicleType: 'bicycle',
            riderVehicleNumber: null,
            riderIsOnline: true,
            riderPhone: '+918888888888',
            riderLatitude: '28.465',
            riderLongitude: '77.495',
            riderLocationUpdatedAt: null,
            riderLocationCapturedAt: null,
          },
        ],
        2,
      );

      const res = await service.getActiveDeliveries({ page: 1, limit: 20 });
      expect(res.data[0].restaurantLocation).toBeNull();
      expect(res.data[0].customerLocation).toBeNull();
      expect(res.data[0].location).toBeNull();
      expect(res.data[0].rider?.fullName).toBeNull();
      expect(res.data[0].rider?.name).toBe('Rider');

      expect(res.data[1].location?.freshness).toBe('stale');
      expect(res.data[1].location?.isFresh).toBe(false);
      expect(res.data[1].location?.ageSeconds).toBeNull();
      expect(res.data[1].customerLocation).toEqual({
        latitude: 28.47,
        longitude: 77.5,
        address: 'Alpha 1, Greater Noida',
      });
    });
  });
});

