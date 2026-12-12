import type { HelmetOptions } from 'helmet';

/**
 * Builds Helmet middleware options compatible with:
 * - JSON REST APIs
 * - Cross-origin image loading from GET /api/v1/public/media/:id
 * - Razorpay hosted checkout page (which sets its own per-request nonce CSP)
 */
export function buildHelmetOptions(isProduction: boolean): HelmetOptions {
  return {
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    frameguard: { action: 'deny' },
    noSniff: true,
    hidePoweredBy: true,
    referrerPolicy: { policy: 'no-referrer' },
    hsts: isProduction
      ? {
          maxAge: 15552000,
          includeSubDomains: true,
        }
      : false,
  };
}
