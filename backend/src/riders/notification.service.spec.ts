import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { NotificationService, isExpoPushToken } from './notification.service';

describe('NotificationService', () => {
  let service: NotificationService;
  let mockDb: any;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    originalFetch = global.fetch;

    mockDb = {
      delete: jest.fn(),
      insert: jest.fn(),
      select: jest.fn(),
    };

    service = new NotificationService(mockDb);
  });

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('validates Expo push token format and rejects non-Expo tokens', async () => {
    expect(isExpoPushToken('ExponentPushToken[abc123]')).toBe(true);
    expect(isExpoPushToken('ExpoPushToken[xyz-999]')).toBe(true);
    expect(isExpoPushToken('fcm-raw-native-token')).toBe(false);

    await expect(
      service.registerDeviceToken('rider-1', 'fcm-raw-native-token', 'android'),
    ).rejects.toThrow(BadRequestException);

    await expect(
      service.registerUserDeviceToken('user-1', 'customer', 'invalid-token', 'android'),
    ).rejects.toThrow(BadRequestException);
  });

  it('deduplicates rider tokens across accounts and evicts prior rider cache entry', async () => {
    const deleteReturning = jest.fn().mockResolvedValue([{ riderId: 'rider-old' }]);
    const deleteWhere = jest.fn().mockReturnValue({ returning: deleteReturning });
    mockDb.delete.mockReturnValue({ where: deleteWhere });

    const onConflictDoUpdate = jest.fn().mockResolvedValue(undefined);
    const values = jest.fn().mockReturnValue({ onConflictDoUpdate });
    mockDb.insert.mockReturnValue({ values });

    // Seed old rider in cache
    mockDb.select.mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([
            { token: 'ExponentPushToken[shared-device]', platform: 'android', updatedAt: new Date() },
          ]),
        }),
      }),
    });
    const oldCached = await service.getDeviceToken('rider-old');
    expect(oldCached?.token).toBe('ExponentPushToken[shared-device]');

    await service.registerDeviceToken('rider-new', 'ExponentPushToken[shared-device]', 'android');

    expect(mockDb.delete).toHaveBeenCalledTimes(1);
    expect(mockDb.insert).toHaveBeenCalledTimes(1);

    // Cache for rider-old should have been evicted
    mockDb.select.mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([]),
        }),
      }),
    });
    await expect(service.getDeviceToken('rider-old')).resolves.toBeUndefined();
  });

  it('registers customer/restaurant tokens keyed by token and unregisters cleanly', async () => {
    const onConflictDoUpdate = jest.fn().mockResolvedValue(undefined);
    const values = jest.fn().mockReturnValue({ onConflictDoUpdate });
    mockDb.insert.mockReturnValue({ values });

    const res = await service.registerUserDeviceToken(
      'cust-1',
      'customer',
      'ExponentPushToken[cust-token]',
      'ios',
    );
    expect(res).toEqual({ success: true, userId: 'cust-1', appRole: 'customer' });
    expect(onConflictDoUpdate).toHaveBeenCalled();

    const deleteReturning = jest.fn().mockResolvedValue([{ token: 'ExponentPushToken[cust-token]' }]);
    mockDb.delete.mockReturnValue({
      where: jest.fn().mockReturnValue({ returning: deleteReturning }),
    });

    const unreg = await service.unregisterUserDeviceToken('cust-1', {
      appRole: 'customer',
      token: 'ExponentPushToken[cust-token]',
    });
    expect(unreg).toEqual({ success: true, removedCount: 1 });
  });

  it('dispatches via Expo Push API only, strips OTP keys, and never calls legacy FCM', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ status: 'ok', id: 'ticket-1' }] }),
    });
    global.fetch = fetchMock as any;

    mockDb.select.mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockResolvedValue([
          { token: 'ExponentPushToken[cust-token-1]', userId: 'cust-1', platform: 'android' },
        ]),
      }),
    });

    const ok = await service.notifyCustomer({
      userId: 'cust-1',
      appRole: 'customer',
      orderId: 'order-1',
      type: 'order_confirmed',
      title: 'Order Confirmed',
      body: 'Kitchen confirmed your order.',
      data: {
        orderNumber: 'FL-1001',
        deliveryOtp: '9999',
        otp: '1234',
        nested: { handoverOtp: '5678', safe: 'kept' },
      },
    });

    expect(ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://exp.host/--/api/v2/push/send');
    expect(url).not.toContain('fcm.googleapis.com');

    const sentPayload = JSON.parse(init.body)[0];
    expect(sentPayload.data.orderNumber).toBe('FL-1001');
    expect(sentPayload.data.nested.safe).toBe('kept');
    expect(sentPayload.data).not.toHaveProperty('deliveryOtp');
    expect(sentPayload.data).not.toHaveProperty('otp');
    expect(sentPayload.data.nested).not.toHaveProperty('handoverOtp');
  });

  it('dispatches to active outlet staff + restaurant owner and deduplicates recipient tokens', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: [{ status: 'ok' }, { status: 'ok' }] }),
    });
    global.fetch = fetchMock as any;

    mockDb.select
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue([{ userId: 'staff-1' }, { userId: 'owner-1' }]),
        }),
      })
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          innerJoin: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({
              limit: jest.fn().mockResolvedValue([{ ownerId: 'owner-1' }]),
            }),
          }),
        }),
      })
      .mockReturnValueOnce({
        from: jest.fn().mockReturnValue({
          where: jest.fn().mockResolvedValue([
            { token: 'ExponentPushToken[tablet-1]', userId: 'staff-1', platform: 'android' },
            { token: 'ExponentPushToken[tablet-1]', userId: 'owner-1', platform: 'android' },
            { token: 'ExponentPushToken[owner-phone]', userId: 'owner-1', platform: 'ios' },
          ]),
        }),
      });

    const ok = await service.notifyOutletStaff({
      outletId: 'outlet-1',
      orderId: 'order-1',
      type: 'order_placed',
      title: 'New Order Received',
      body: 'Order FL-1001 is waiting.',
    });

    expect(ok).toBe(true);
    const messages = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(messages).toHaveLength(2);
    expect(messages.map((m: any) => m.to)).toEqual([
      'ExponentPushToken[tablet-1]',
      'ExponentPushToken[owner-phone]',
    ]);
  });

  it('purges dead tokens reported as DeviceNotRegistered without throwing on provider failure', async () => {
    const fetchMock = jest
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }],
        }),
      })
      .mockRejectedValueOnce(new Error('Network down'));
    global.fetch = fetchMock as any;

    // Seed rider token
    mockDb.select.mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([
            { token: 'ExponentPushToken[dead-token]', platform: 'android', updatedAt: new Date() },
          ]),
        }),
      }),
    });

    mockDb.delete
      .mockReturnValueOnce({
        where: jest.fn().mockReturnValue({
          returning: jest.fn().mockResolvedValue([{ riderId: 'rider-1' }]),
        }),
      })
      .mockReturnValueOnce({
        where: jest.fn().mockResolvedValue(undefined),
      });

    const res1 = await service.notifyRider({
      riderId: 'rider-1',
      orderId: 'order-1',
      deliveryId: 'del-1',
      type: 'delivery_assigned',
      title: 'Offer',
      body: 'New offer',
    });
    expect(res1).toBe(true);
    expect(mockDb.delete).toHaveBeenCalledTimes(2);

    // Cache should be cleared; seed another token and test provider failure gracefully returns false
    mockDb.select.mockReturnValue({
      from: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({
          limit: jest.fn().mockResolvedValue([
            { token: 'ExponentPushToken[live-token]', platform: 'android', updatedAt: new Date() },
          ]),
        }),
      }),
    });

    const res2 = await service.notifyRider({
      riderId: 'rider-2',
      orderId: 'order-2',
      deliveryId: 'del-2',
      type: 'delivery_assigned',
      title: 'Offer',
      body: 'New offer',
    });
    expect(res2).toBe(false);
  });
});
