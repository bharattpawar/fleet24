import 'reflect-metadata';
import { AppThrottlerGuard } from './app-throttler.guard';
import { HealthController } from '../health/health.controller';
import { AuthController } from '../auth/auth.controller';
import { PaymentsController } from '../payments/payments.controller';
import { DatabaseService } from '../database/database.service';
import { TrackingGateway } from '../tracking/tracking.gateway';

describe('AppThrottlerGuard & Lifecycle Shutdown Hooks', () => {
  const createGuard = () =>
    new AppThrottlerGuard(
      { throttlers: [{ name: 'default', ttl: 60000, limit: 120 }] } as any,
      {} as any,
      {} as any,
    );

  it('tracks auth endpoints strictly by client IP even when a user object is present', async () => {
    const guard = createGuard();
    await expect(
      (guard as any).getTracker({
        originalUrl: '/api/v1/auth/otp/request',
        ip: '203.0.113.10',
        user: { userId: 'u-1' },
      }),
    ).resolves.toBe('ip:203.0.113.10');
  });

  it('tracks authenticated general API requests by userId and falls back to IP when anonymous', async () => {
    const guard = createGuard();
    await expect(
      (guard as any).getTracker({
        originalUrl: '/api/v1/orders',
        ip: '203.0.113.10',
        user: { userId: 'u-42' },
      }),
    ).resolves.toBe('user:u-42');

    await expect(
      (guard as any).getTracker({
        originalUrl: '/api/v1/restaurants',
        ip: '198.51.100.7',
      }),
    ).resolves.toBe('ip:198.51.100.7');
  });

  it('configures explicit throttle metadata for health checks, auth routes, and Razorpay webhooks', () => {
    expect(Reflect.getMetadata('THROTTLER:SKIPdefault', HealthController)).toBe(true);

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.requestOtp)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.verifyOtp)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.googleAuth)).toBe(10);
    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', AuthController.prototype.refreshTokens)).toBe(15);

    expect(Reflect.getMetadata('THROTTLER:LIMITdefault', PaymentsController.prototype.handleWebhook)).toBe(300);
  });

  it('closes the PostgreSQL pool and Socket.IO server on module destroy', async () => {
    const endMock = jest.fn().mockResolvedValue(undefined);
    const dbService = new DatabaseService({ end: endMock } as any, {} as any);
    await dbService.onModuleDestroy();
    expect(endMock).toHaveBeenCalledTimes(1);

    const gateway = new TrackingGateway({} as any, {} as any, {} as any, {} as any);
    const closeMock = jest.fn((cb?: () => void) => cb?.());
    gateway.server = { close: closeMock } as any;
    await gateway.onModuleDestroy();
    expect(closeMock).toHaveBeenCalledTimes(1);
  });
});
