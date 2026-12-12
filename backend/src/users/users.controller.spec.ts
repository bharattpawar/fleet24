import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import { UsersController } from './users.controller';

describe('UsersController device token endpoints', () => {
  let controller: UsersController;
  let mockNotificationService: any;

  beforeEach(() => {
    mockNotificationService = {
      registerUserDeviceToken: jest.fn().mockResolvedValue({
        success: true,
        userId: 'user-1',
        appRole: 'customer',
      }),
      unregisterUserDeviceToken: jest.fn().mockResolvedValue({
        success: true,
        removedCount: 1,
      }),
    };

    controller = new UsersController(
      {} as any,
      {} as any,
      mockNotificationService,
    );
  });

  it('rejects customer attempting to register a restaurant_staff push token', async () => {
    await expect(
      controller.registerDeviceToken(
        { userId: 'cust-1', phone: '9999999999', sessionId: 's1', roles: ['customer'] },
        { token: 'ExponentPushToken[abc]', appRole: 'restaurant_staff', platform: 'android' },
      ),
    ).rejects.toThrow(ForbiddenException);
    expect(mockNotificationService.registerUserDeviceToken).not.toHaveBeenCalled();
  });

  it('registers device token when authenticated user holds the matching appRole', async () => {
    const res = await controller.registerDeviceToken(
      { userId: 'user-1', phone: '9999999999', sessionId: 's1', roles: ['customer'] },
      { token: 'ExponentPushToken[abc]', appRole: 'customer', platform: 'ios' },
    );

    expect(mockNotificationService.registerUserDeviceToken).toHaveBeenCalledWith(
      'user-1',
      'customer',
      'ExponentPushToken[abc]',
      'ios',
    );
    expect(res.success).toBe(true);
  });

  it('unregisters user device token scoped by appRole and token on logout', async () => {
    const res = await controller.unregisterDeviceToken(
      { userId: 'user-1', phone: '9999999999', sessionId: 's1', roles: ['customer'] },
      { appRole: 'customer', token: 'ExponentPushToken[abc]' },
    );

    expect(mockNotificationService.unregisterUserDeviceToken).toHaveBeenCalledWith('user-1', {
      appRole: 'customer',
      token: 'ExponentPushToken[abc]',
    });
    expect(res).toEqual({ success: true, removedCount: 1 });
  });
});
