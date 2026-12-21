import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { RiderOffersService } from './rider-offers.service';
import { RiderAssignmentService } from './rider-assignment.service';
import { NotificationService } from './notification.service';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { AdminFinanceService } from '../admin/admin-finance.service';
import { FinancialSettingsService } from '../admin/financial-settings.service';
import { RidersService } from './riders.service';

describe('RiderOffersService', () => {
  let service: RiderOffersService;
  let mockDb: any;
  let mockRiderAssignmentService: any;
  let mockNotificationService: any;
  let mockConfigService: any;
  let mockTrackingPublisher: any;

  const mockRider = {
    id: 'rider-uuid-1',
    userId: 'user-uuid-1',
    fullName: 'Ravi Rider',
    verificationStatus: 'approved',
    availabilityStatus: 'available',
    isOnline: true,
    currentActiveOrdersCount: 1,
    maxActiveOrders: 2,
  };

  const mockDelivery = {
    id: 'delivery-uuid-1',
    orderId: 'order-uuid-1',
    riderId: 'rider-uuid-1',
    status: 'assigned',
    distanceMeters: '1200.00',
    offerExpiresAt: new Date(Date.now() + 50 * 1000), // unexpired
  };

  beforeEach(async () => {
    mockDb = {
      query: {
        riders: {
          findFirst: jest.fn().mockResolvedValue(mockRider),
        },
        deliveries: {
          findMany: jest.fn(),
          findFirst: jest.fn(),
        },
        orders: {
          findFirst: jest.fn(),
        },
        riderLocations: {
          findFirst: jest.fn(),
        },
      },
      select: jest.fn(),
      update: jest.fn(),
      insert: jest.fn(),
      transaction: jest.fn(async (callback) => callback(mockDb)),
    };

    mockRiderAssignmentService = {
      assignOrder: jest.fn().mockResolvedValue({ assigned: true }),
      releaseDelivery: jest.fn().mockResolvedValue({ released: true, orderId: 'order-uuid-1', message: 'ok' }),
    };

    mockNotificationService = {
      notifyRider: jest.fn().mockResolvedValue(true),
    };

    mockConfigService = {
      get: jest.fn().mockReturnValue('mock-delivery-otp-secret'),
    };

    mockTrackingPublisher = {
      publishStatusUpdated: jest.fn(),
      publishStatusUpdatedToRider: jest.fn(),
      publishDeliveryCompleted: jest.fn(),
      publishDeliveryCancelled: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RiderOffersService,
        {
          provide: DRIZZLE_CONNECTION,
          useValue: mockDb,
        },
        {
          provide: RiderAssignmentService,
          useValue: mockRiderAssignmentService,
        },
        {
          provide: NotificationService,
          useValue: mockNotificationService,
        },
        {
          provide: ConfigService,
          useValue: mockConfigService,
        },
        {
          provide: TrackingPublisherService,
          useValue: mockTrackingPublisher,
        },
        {
          provide: RidersService,
          useValue: {
            calculateLocationFreshness: jest.fn().mockReturnValue({ freshness: 'fresh', ageSeconds: 15 }),
          },
        },
        {
          provide: AdminFinanceService,
          useValue: {
            recordDeliveryEarning: jest.fn().mockResolvedValue({ id: 'earning-1' }),
          },
        },
        {
          provide: FinancialSettingsService,
          useValue: {
            consumeRestaurantDeliveryCredit: jest.fn().mockResolvedValue({ usedCredits: 1 }),
          },
        },
      ],
    }).compile();

    service = module.get<RiderOffersService>(RiderOffersService);
  });

  describe('acknowledgeAssignment (older builds that still call accept)', () => {
    it('confirms a delivery the rider already holds, writing nothing', async () => {
      mockDb.query.deliveries.findFirst.mockResolvedValueOnce({ ...mockDelivery, status: 'accepted' });

      await expect(service.acknowledgeAssignment('user-uuid-1', 'order-uuid-1')).resolves.toMatchObject({ status: 'accepted' });
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('refuses a delivery held by someone else', async () => {
      mockDb.query.deliveries.findFirst.mockResolvedValueOnce({ ...mockDelivery, riderId: 'someone-else' });

      await expect(service.acknowledgeAssignment('user-uuid-1', 'order-uuid-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('rejectOffer (now: the assigned rider cannot fulfil the delivery, before pickup)', () => {
    it('hands the release to dispatch, scoped to this rider, with the stated reason', async () => {
      const result = await service.rejectOffer('user-uuid-1', 'order-uuid-1', { reason: 'Bike broke down' } as any);

      expect(mockRiderAssignmentService.releaseDelivery).toHaveBeenCalledWith({
        orderId: 'order-uuid-1',
        riderId: 'rider-uuid-1',
        reason: 'Rider could not fulfil: Bike broke down',
      });
      expect(result).toMatchObject({ orderId: 'order-uuid-1', status: 'released' });
    });

    it('uses a default reason when none is given', async () => {
      await service.rejectOffer('user-uuid-1', 'order-uuid-1', {} as any);

      expect(mockRiderAssignmentService.releaseDelivery).toHaveBeenCalledWith(
        expect.objectContaining({ reason: 'Rider could not fulfil the delivery' }),
      );
    });

    it('reports a repeated request as already released instead of failing', async () => {
      mockRiderAssignmentService.releaseDelivery.mockResolvedValueOnce({
        released: false,
        orderId: 'order-uuid-1',
        message: 'This delivery is already back with dispatch.',
      });

      await expect(service.rejectOffer('user-uuid-1', 'order-uuid-1', {} as any)).resolves.toMatchObject({
        status: 'already_released',
      });
    });

    it('lets dispatch refuse a rider who does not hold the delivery, or one that is already picked up', async () => {
      mockRiderAssignmentService.releaseDelivery.mockRejectedValueOnce(new ForbiddenException('This delivery does not belong to you'));
      await expect(service.rejectOffer('user-uuid-1', 'order-uuid-1', {} as any)).rejects.toThrow(ForbiddenException);

      mockRiderAssignmentService.releaseDelivery.mockRejectedValueOnce(new BadRequestException('already been picked up'));
      await expect(service.rejectOffer('user-uuid-1', 'order-uuid-1', {} as any)).rejects.toThrow(BadRequestException);
    });
  });

  describe('State transitions: confirmArrival and confirmPickup', () => {
    it('transitions from accepted to at_restaurant upon arrival confirmation', async () => {
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            for: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'accepted' }]),
          }),
        }),
      });

      mockDb.update.mockReturnValueOnce({
        set: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            returning: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'at_restaurant' }]),
          }),
        }),
      });

      const res = await service.confirmArrival('user-uuid-1', 'order-uuid-1');
      expect(res.status).toBe('at_restaurant');
    });

    it('rejects confirmArrival if current delivery status is not accepted', async () => {
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            for: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'assigned' }]),
          }),
        }),
      });

      await expect(service.confirmArrival('user-uuid-1', 'order-uuid-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('transitions from at_restaurant to picked_up and advances order to out_for_delivery', async () => {
      mockDb.select
        // 1. Order lock (must be ready_for_pickup)
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              for: jest.fn().mockResolvedValueOnce([{ id: 'order-uuid-1', status: 'ready_for_pickup' }]),
            }),
          }),
        })
        // 2. Delivery lock
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              for: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'at_restaurant' }]),
            }),
          }),
        });

      mockDb.update
        // 1. Orders compare-and-set update
        .mockReturnValueOnce({
          set: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              returning: jest.fn().mockResolvedValueOnce([{ id: 'order-uuid-1' }]),
            }),
          }),
        })
        // 2. Deliveries update
        .mockReturnValueOnce({
          set: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              returning: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'picked_up' }]),
            }),
          }),
        });

      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockResolvedValueOnce([{}]),
      });

      const res = await service.confirmPickup('user-uuid-1', 'order-uuid-1');
      expect(res.status).toBe('picked_up');
    });
  });

  describe('confirmArrivedCustomer', () => {
    it('transitions from picked_up to arrived_customer successfully', async () => {
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            for: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'picked_up' }]),
          }),
        }),
      });

      mockDb.update.mockReturnValueOnce({
        set: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            returning: jest.fn().mockResolvedValueOnce([{
              ...mockDelivery,
              status: 'arrived_customer',
              arrivedCustomerAt: new Date(),
            }]),
          }),
        }),
      });

      const res = await service.confirmArrivedCustomer('user-uuid-1', 'order-uuid-1');
      expect(res.status).toBe('arrived_customer');
      expect(res.arrivedCustomerAt).toBeDefined();
    });

    it('returns idempotently if already arrived_customer', async () => {
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            for: jest.fn().mockResolvedValueOnce([{
              ...mockDelivery,
              status: 'arrived_customer',
              arrivedCustomerAt: new Date(),
            }]),
          }),
        }),
      });

      const res = await service.confirmArrivedCustomer('user-uuid-1', 'order-uuid-1');
      expect(res.status).toBe('arrived_customer');
    });

    it('rejects confirmArrivedCustomer if delivery status is not picked_up or arrived_customer', async () => {
      mockDb.select.mockReturnValueOnce({
        from: jest.fn().mockReturnValueOnce({
          where: jest.fn().mockReturnValueOnce({
            for: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'at_restaurant' }]),
          }),
        }),
      });

      await expect(service.confirmArrivedCustomer('user-uuid-1', 'order-uuid-1')).rejects.toThrow(
        BadRequestException,
      );
    });
  });

  /** Mocks the selects/updates/insert that finalizeDelivery runs after the delivery row is locked. */
  function mockFinalizeChain() {
    const historyValues = jest.fn().mockResolvedValueOnce([{}]);
    // Rider select for lock
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockReturnValueOnce({
          for: jest.fn().mockResolvedValueOnce([mockRider]),
        }),
      }),
    });
    // Rider capacity update
    mockDb.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockResolvedValueOnce([{ ...mockRider, currentActiveOrdersCount: 0 }]),
      }),
    });
    // Delivery -> completed
    mockDb.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([{ ...mockDelivery, status: 'completed' }]),
        }),
      }),
    });
    // Order -> delivered
    mockDb.update.mockReturnValueOnce({
      set: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockResolvedValueOnce([{ id: 'order-uuid-1' }]),
      }),
    });
    // Status history insert
    mockDb.insert.mockReturnValueOnce({ values: historyValues });
    // Order select for accounting
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockResolvedValueOnce([{ orderNumber: 'FL-20261030-1001', outletId: 'outlet-uuid-1' }]),
      }),
    });
    // Outlet select for restaurantId
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockResolvedValueOnce([{ restaurantId: 'rest-uuid-1' }]),
      }),
    });
    return { historyValues };
  }

  function mockLockedDelivery(delivery: any) {
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockReturnValueOnce({
          for: jest.fn().mockResolvedValueOnce([delivery]),
        }),
      }),
    });
  }

  function mockOrderOwner(order: any) {
    const rows = order ? [order] : [];
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockReturnValueOnce(
          Object.assign(Promise.resolve(rows), { for: jest.fn().mockResolvedValueOnce(rows) }),
        ),
      }),
    });
  }

  /** The order row is locked before the delivery row (one lock order everywhere). */
  function mockOrderLock() {
    mockDb.select.mockReturnValueOnce({
      from: jest.fn().mockReturnValueOnce({
        where: jest.fn().mockReturnValueOnce({
          for: jest.fn().mockResolvedValueOnce([{ id: 'order-uuid-1' }]),
        }),
      }),
    });
  }

  describe('completeDelivery (rider marks delivered)', () => {
    it('completes from arrived_customer without any OTP and releases rider capacity', async () => {
      mockOrderLock();
      mockLockedDelivery({ ...mockDelivery, status: 'arrived_customer', arrivedCustomerAt: new Date() });
      const { historyValues } = mockFinalizeChain();

      const res = await service.completeDelivery('user-uuid-1', 'order-uuid-1');

      expect(res.status).toBe('completed');
      expect(mockDb.update).toHaveBeenCalledTimes(3);
      expect(historyValues).toHaveBeenCalledWith(
        expect.objectContaining({ newStatus: 'delivered', changedByUserId: 'user-uuid-1', reason: 'Marked delivered by rider' }),
      );
      expect(mockTrackingPublisher.publishDeliveryCompleted).toHaveBeenCalled();
      // The rider closed it themselves, so no "customer confirmed" push to the rider.
      expect(mockNotificationService.notifyRider).not.toHaveBeenCalled();
    });

    it('is idempotent if delivery is already completed', async () => {
      mockOrderLock();
      mockLockedDelivery({ ...mockDelivery, status: 'completed' });

      const res = await service.completeDelivery('user-uuid-1', 'order-uuid-1');
      expect(res.status).toBe('completed');
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('rejects completion before the rider has arrived at the customer', async () => {
      mockOrderLock();
      mockLockedDelivery({ ...mockDelivery, status: 'picked_up' });

      await expect(service.completeDelivery('user-uuid-1', 'order-uuid-1')).rejects.toThrow(BadRequestException);
    });

    it('rejects completion of another rider\'s delivery', async () => {
      mockOrderLock();
      mockLockedDelivery({ ...mockDelivery, status: 'arrived_customer', riderId: 'someone-else' });

      await expect(service.completeDelivery('user-uuid-1', 'order-uuid-1')).rejects.toThrow(ForbiddenException);
    });
  });

  describe('confirmDeliveryByCustomer ("I got my order")', () => {
    it('completes a picked-up order, records the customer, and tells the rider', async () => {
      mockOrderOwner({ id: 'order-uuid-1', customerId: 'customer-user-uuid' });
      mockLockedDelivery({ ...mockDelivery, status: 'picked_up', arrivedCustomerAt: null });
      const { historyValues } = mockFinalizeChain();

      const res = await service.confirmDeliveryByCustomer('customer-user-uuid', 'order-uuid-1');

      expect(res.status).toBe('completed');
      expect(historyValues).toHaveBeenCalledWith(
        expect.objectContaining({
          changedByUserId: 'customer-user-uuid',
          reason: 'Customer confirmed they received the order',
        }),
      );
      expect(mockTrackingPublisher.publishStatusUpdatedToRider).toHaveBeenCalledWith(
        'rider-uuid-1',
        expect.objectContaining({ orderId: 'order-uuid-1', status: 'completed' }),
      );
      expect(mockNotificationService.notifyRider).toHaveBeenCalledWith(
        expect.objectContaining({ riderId: 'rider-uuid-1', type: 'delivery_completed' }),
      );
    });

    it('also works after the rider has marked arrival', async () => {
      mockOrderOwner({ id: 'order-uuid-1', customerId: 'customer-user-uuid' });
      mockLockedDelivery({ ...mockDelivery, status: 'arrived_customer', arrivedCustomerAt: new Date() });
      mockFinalizeChain();

      const res = await service.confirmDeliveryByCustomer('customer-user-uuid', 'order-uuid-1');
      expect(res.status).toBe('completed');
    });

    it('is idempotent if the rider already marked it delivered', async () => {
      mockOrderOwner({ id: 'order-uuid-1', customerId: 'customer-user-uuid' });
      mockLockedDelivery({ ...mockDelivery, status: 'completed' });

      const res = await service.confirmDeliveryByCustomer('customer-user-uuid', 'order-uuid-1');
      expect(res).toMatchObject({ status: 'completed', alreadyCompleted: true });
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('rejects confirmation before the rider has picked up the order', async () => {
      mockOrderOwner({ id: 'order-uuid-1', customerId: 'customer-user-uuid' });
      mockLockedDelivery({ ...mockDelivery, status: 'at_restaurant' });

      await expect(service.confirmDeliveryByCustomer('customer-user-uuid', 'order-uuid-1')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('does not let a customer confirm someone else\'s order', async () => {
      mockOrderOwner({ id: 'order-uuid-1', customerId: 'another-customer' });

      await expect(service.confirmDeliveryByCustomer('customer-user-uuid', 'order-uuid-1')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockDb.update).not.toHaveBeenCalled();
    });
  });

  describe('getDeliveryForCustomer', () => {
    it('returns delivery tracking and lets the owner confirm once the order is picked up', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce({
        id: 'order-uuid-1',
        customerId: 'customer-user-uuid',
        orderNumber: 'ORD-1234',
        status: 'out_for_delivery',
        placedAt: new Date(),
        confirmedAt: new Date(),
        outlet: {
          name: 'Tasty Bites',
          address: '123 Food Street',
          phone: '+919999988888',
          latitude: '28.4744000',
          longitude: '77.5040000',
        },
        deliveryAddressSnapshot: { address: 'Flat 101' },
      });

      mockDb.query.deliveries.findFirst.mockResolvedValueOnce({
        ...mockDelivery,
        status: 'picked_up',
        rider: {
          id: 'rider-uuid-1',
          fullName: 'Ravi Rider',
          vehicleType: 'motorcycle',
          vehicleNumber: 'KA-01-AB-1234',
        },
      });

      const res = await service.getDeliveryForCustomer('customer-user-uuid', 'order-uuid-1');
      expect(res.orderId).toBe('order-uuid-1');
      expect(res.canConfirmDelivery).toBe(true);
      // Outlet coordinates come through as numbers for the customer's tracking map.
      expect(res.restaurant).toMatchObject({ latitude: 28.4744, longitude: 77.504 });
      expect(res).not.toHaveProperty('deliveryOtp');
      expect(res.rider?.fullName).toBe('Ravi Rider');
    });

    it('throws NotFoundException if customer does not own the order or order does not exist', async () => {
      mockDb.query.orders.findFirst.mockResolvedValueOnce(null);

      await expect(
        service.getDeliveryForCustomer('customer-user-uuid', 'order-uuid-1'),
      ).rejects.toThrow(NotFoundException);
    });
  });

  describe('Post-commit notification boundary', () => {
    it('does not dispatch WebSocket or push notifications if confirmPickup transaction rolls back', async () => {
      mockDb.query.riders.findFirst.mockResolvedValueOnce({ id: 'rider-uuid-1', userId: 'user-uuid-1' });
      mockDb.transaction.mockImplementationOnce(async () => {
        throw new Error('Simulated DB commit failure');
      });

      await expect(service.confirmPickup('user-uuid-1', 'order-uuid-1')).rejects.toThrow(
        'Simulated DB commit failure',
      );
      expect(mockTrackingPublisher.publishStatusUpdated).not.toHaveBeenCalled();
      expect(mockNotificationService.notifyRider).not.toHaveBeenCalled();
    });
  });

  it('wishes a good meal for food only', () => {
    const notifyCustomerForOrder = jest.fn().mockResolvedValue(undefined);
    const send = (vertical?: string) =>
      (RiderOffersService.prototype as any).dispatchFinalizePostCommit.call(
        { notificationService: { notifyCustomerForOrder } },
        { customerPush: { orderId: 'o', deliveryId: 'd', orderNumber: 'FL-1', vertical } },
      );
    send('restaurant');
    send('grocery');
    expect(notifyCustomerForOrder.mock.calls.map(([message]) => message.body)).toEqual([
      'Order FL-1 has been delivered. Enjoy your meal!',
      'Order FL-1 has been delivered.',
    ]);
  });
});

