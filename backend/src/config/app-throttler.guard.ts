import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';

/**
 * In-memory rate-limiting guard backed by @nestjs/throttler.
 * - Uses Express `req.ip` (governed by explicit TRUST_PROXY topology) for unauthenticated/auth routes.
 * - Keys authenticated normal API requests by `user:<id>` so users sharing NAT Wi-Fi are isolated.
 *
 * Scaling note: Until Redis storage is provisioned, counters are local to each backend instance.
 */
@Injectable()
export class AppThrottlerGuard extends ThrottlerGuard {
  protected async getTracker(req: Record<string, any>): Promise<string> {
    const path = String(req.originalUrl || req.url || '');
    const isAuthPath = path.includes('/auth/') && !path.endsWith('/auth/me') && !path.endsWith('/auth/logout');
    const userId = req.user?.userId;
    if (!isAuthPath && typeof userId === 'string' && userId.length > 0) {
      return `user:${userId}`;
    }

    const ip =
      (typeof req.ip === 'string' && req.ip.trim()) ||
      req.socket?.remoteAddress ||
      'unknown';
    return `ip:${ip}`;
  }
}
