import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
} from '@nestjs/common';
import { RiderAssignmentService } from './rider-assignment.service';
import { NotificationService } from './notification.service';
import { TrackingPublisherService } from '../tracking/tracking-publisher.service';
import { DRIZZLE_CONNECTION } from '../database/database.constants';

describe('RiderAssignmentService', () => {
  let service: RiderAssignmentService;
  let mockDb: any;
  let mockNotificationService: any;

  // Pari Chowk, Greater Noida
  const outletLat = 28.4682;
  const outletLon = 77.5117;

  // Mock Rider A: 1.2 km away
  const mockRiderA = {
    riderId: 'rider-uuid-a',
    userId: 'user-uuid-a',
    fullName: 'Rider Alpha',
    verificationStatus: 'approved',
    availabilityStatus: 'available',
    suspensionReason: null,
    currentActiveOrdersCount: 0,
    maxActiveOrders: 2,
    latitude: '28.4750000',
    longitude: '77.5150000',
    capturedAt: new Date(),
    updatedAt: new Date(),
  };

  // Mock Rider B: 2.1 km away
  const mockRiderB = {
    riderId: 'rider-uuid-b',
    userId: 'user-uuid-b',
    fullName: 'Rider Beta',
    verificationStatus: 'approved',
    availabilityStatus: 'available',
    suspensionReason: null,
    currentActiveOrdersCount: 0,
    maxActiveOrders: 2,
    latitude: '28.4744000',
    longitude: '77.4912000',
    capturedAt: new Date(),
    updatedAt: new Date(),
  };

  // Mock Rider C: 4.5 km away (outside 3 KM)
  const mockRiderC = {
    riderId: 'rider-uuid-c',
    userId: 'user-uuid-c',
    fullName: 'Rider Gamma',
    verificationStatus: 'approved',
    availabilityStatus: 'available',
    suspensionReason: null,
    currentActiveOrdersCount: 0,
    maxActiveOrders: 2,
    latitude: '28.4300000',
    longitude: '77.5400000',
    capturedAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockDb = {
      select: jest.fn(),
      insert: jest.fn(),
      update: jest.fn(),
      transaction: jest.fn(async (callback) => callback(mockDb)),
    };

    mockNotificationService = {
      notifyRider: jest.fn().mockResolvedValue(true),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RiderAssignmentService,
        {
          provide: DRIZZLE_CONNECTION,
          useValue: mockDb,
        },
        {
          provide: NotificationService,
          useValue: mockNotificationService,
        },
        {
          provide: TrackingPublisherService,
          useValue: {
            publishRiderAssigned: jest.fn(),
          },
        },
      ],
    }).compile();

    service = module.get<RiderAssignmentService>(RiderAssignmentService);
  });

  describe('isLocationFresh', () => {
    it('returns true when updatedAt and capturedAt are within 300 seconds', () => {
      const freshDate = new Date(Date.now() - 30 * 1000);
      expect(service.isLocationFresh(freshDate, freshDate)).toBe(true);
    });

    it('returns false when updatedAt is null or older than 300 seconds', () => {
      expect(service.isLocationFresh(null, new Date())).toBe(false);
      const staleDate = new Date(Date.now() - 350 * 1000);
      expect(service.isLocationFresh(staleDate, new Date())).toBe(false);
    });

    it('returns false when capturedAt is older than 300 seconds even if updatedAt is recent', () => {
      const freshUpdate = new Date(Date.now() - 5 * 1000);
      const staleGps = new Date(Date.now() - 400 * 1000);
      expect(service.isLocationFresh(freshUpdate, staleGps)).toBe(false);
    });
  });

  describe('findBestCandidateRider', () => {
    it('selects nearest eligible rider when multiple riders are available within 3 KM', async () => {
      // Mock db.select for rawRiders and then activeOffers
      mockDb.select
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            innerJoin: jest.fn().mockReturnValueOnce({
              where: jest.fn().mockResolvedValueOnce([mockRiderB, mockRiderA]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              groupBy: jest.fn().mockResolvedValueOnce([]), // no pending offers
            }),
          }),
        });

      const { bestCandidate, candidatesCount } = await service.findBestCandidateRider(
        outletLat,
        outletLon,
        mockDb,
      );

      expect(candidatesCount).toBe(2);
      expect(bestCandidate).toBeDefined();
      expect(bestCandidate?.riderId).toBe('rider-uuid-a'); // Rider A is closer than Rider B
      expect(bestCandidate?.distanceMeters).toBeLessThan(1500);
    });

    it('rejects rider outside 3 KM threshold', async () => {
      mockDb.select
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            innerJoin: jest.fn().mockReturnValueOnce({
              where: jest.fn().mockResolvedValueOnce([mockRiderC]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              groupBy: jest.fn().mockResolvedValueOnce([]),
            }),
          }),
        });

      const { bestCandidate, candidatesCount } = await service.findBestCandidateRider(
        outletLat,
        outletLon,
        mockDb,
      );

      expect(candidatesCount).toBe(0);
      expect(bestCandidate).toBeNull();
    });

    it('rejects rider whose capacity is full due to active orders or pending offers', async () => {
      const fullRider = {
        ...mockRiderA,
        currentActiveOrdersCount: 2, // max is 2
        maxActiveOrders: 2,
      };

      mockDb.select
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            innerJoin: jest.fn().mockReturnValueOnce({
              where: jest.fn().mockResolvedValueOnce([fullRider]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              groupBy: jest.fn().mockResolvedValueOnce([]),
            }),
          }),
        });

      const { bestCandidate, candidatesCount } = await service.findBestCandidateRider(
        outletLat,
        outletLon,
        mockDb,
      );

      expect(candidatesCount).toBe(0);
      expect(bestCandidate).toBeNull();
    });

    it('rejects rider whose capacity is reserved by an active pending offer', async () => {
      const availableRider = {
        ...mockRiderA,
        currentActiveOrdersCount: 1,
        maxActiveOrders: 2,
      };

      mockDb.select
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            innerJoin: jest.fn().mockReturnValueOnce({
              where: jest.fn().mockResolvedValueOnce([availableRider]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              groupBy: jest.fn().mockResolvedValueOnce([
                { riderId: availableRider.riderId, count: 1 }, // 1 pending offer
              ]),
            }),
          }),
        });

      const { bestCandidate, candidatesCount } = await service.findBestCandidateRider(
        outletLat,
        outletLon,
        mockDb,
      );

      // totalCommitted = 1 + 1 = 2 (max 2) => No remaining capacity
      expect(candidatesCount).toBe(0);
      expect(bestCandidate).toBeNull();
    });

    it('rejects rider with stale location (> 300s)', async () => {
      const staleRider = {
        ...mockRiderA,
        updatedAt: new Date(Date.now() - 400 * 1000),
      };

      mockDb.select
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            innerJoin: jest.fn().mockReturnValueOnce({
              where: jest.fn().mockResolvedValueOnce([staleRider]),
            }),
          }),
        })
        .mockReturnValueOnce({
          from: jest.fn().mockReturnValueOnce({
            where: jest.fn().mockReturnValueOnce({
              groupBy: jest.fn().mockResolvedValueOnce([]),
            }),
          }),
        });

      const { bestCandidate, candidatesCount } = await service.findBestCandidateRider(
        outletLat,
        outletLon,
        mockDb,
      );

      expect(candidatesCount).toBe(0);
      expect(bestCandidate).toBeNull();
    });
  });

  // assignOrder, releaseDelivery and their concurrency behaviour: rider-assignment.direct.spec.ts
});
