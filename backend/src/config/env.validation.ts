// Decorator type metadata must be available before the class below is defined, whichever file
// imports this one first (implicit conversion of PORT and other numbers depends on it).
import 'reflect-metadata';
import { parseCorsOrigins } from './cors-origins';
import { parseTrustProxySetting } from './trust-proxy';
import { createHash } from 'crypto';
import { plainToInstance } from 'class-transformer';
import { IsEnum, IsIn, IsNumber, IsOptional, IsString, Matches, validateSync } from 'class-validator';

export enum Environment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export class EnvironmentVariables {
  /**
   * Required, no default: a server that silently fell back to 'development' would accept the
   * development login shortcuts (fixed OTP, master OTP, mock Google token).
   */
  @IsEnum(Environment)
  NODE_ENV!: Environment;

  @IsNumber()
  @IsOptional()
  PORT: number = 4000;

  @IsString()
  DATABASE_URL!: string;

  /** Comma-separated allowed browser origins. Required in production. */
  @IsString()
  @IsOptional()
  CORS_ORIGINS?: string;

  /**
   * Required in production (min 32 chars). Outside production, a per-installation secret is
   * derived from DATABASE_URL when unset, so no secret published in source ever signs tokens.
   */
  @IsString()
  @IsOptional()
  JWT_ACCESS_SECRET?: string;

  /**
   * Explicit application encryption key (AES-256-GCM; 64 hex chars or min 32 chars).
   * Required in production and must be distinct from JWT_ACCESS_SECRET.
   */
  @IsString()
  @IsOptional()
  ENCRYPTION_KEY?: string;

  @IsString()
  @IsOptional()
  JWT_ACCESS_EXPIRY: string = '15m';

  @IsNumber()
  @IsOptional()
  JWT_REFRESH_EXPIRY_DAYS: number = 30;

  /** Public HTTPS base URL of this API server (e.g. https://api.fleet24.in). Optional, validated when set. */
  @IsString()
  @IsOptional()
  PUBLIC_API_URL?: string;

  @IsNumber()
  @IsOptional()
  OTP_EXPIRY_SECONDS: number = 300; // 5 minutes

  @IsNumber()
  @IsOptional()
  OTP_RESEND_COOLDOWN_SECONDS: number = 60; // 1 minute

  @IsNumber()
  @IsOptional()
  OTP_MAX_ATTEMPTS: number = 5;

  /**
   * Enables the development OTP (123456/000000) and mock Google token shortcuts.
   * Honoured only when NODE_ENV=development; ignored everywhere else.
   */
  @IsString()
  @IsOptional()
  ALLOW_DEV_AUTH_BYPASS: string = 'false';

  @IsEnum(['mock', 'msg91'])
  @IsOptional()
  SMS_PROVIDER: 'mock' | 'msg91' = 'mock';

  /** Fixed 6-digit OTP for local testing. Honoured only when NODE_ENV=development. */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'DEV_FIXED_OTP must be exactly 6 digits' })
  DEV_FIXED_OTP?: string;

  @IsString()
  @IsOptional()
  MSG91_AUTH_KEY?: string;

  /** MSG91 Flow / Template ID used as `template_id` in Flow API v5. */
  @IsString()
  @IsOptional()
  MSG91_FLOW_ID?: string;

  /** Approved 6-character DLT Header / Sender ID (optional if bound on the MSG91 Flow). */
  @IsString()
  @IsOptional()
  MSG91_SENDER_ID?: string;

  /** DLT Template ID reference mapped to the MSG91 Flow on the dashboard. */
  @IsString()
  @IsOptional()
  MSG91_DLT_TE_ID?: string;

  /** Template variable name in the MSG91 Flow for the 6-digit OTP (defaults to 'otp'). */
  @IsString()
  @IsOptional()
  MSG91_OTP_VARIABLE: string = 'otp';

  @IsNumber()
  @IsOptional()
  MSG91_TIMEOUT_MS: number = 8000;

  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_ID?: string;

  /** Comma-separated Google OAuth client IDs (web, iOS, Android) accepted as ID-token audiences. */
  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_IDS?: string;

  /**
   * Comma-separated allowlist of payment return URL prefixes (deep-link schemes or https origins).
   * Defaults to the Fleet24 app scheme plus Expo development schemes.
   */
  @IsString()
  @IsOptional()
  PAYMENT_RETURN_URL_ALLOWLIST?: string;

  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_SECRET?: string;

  /** Dodo Payments API key (test key in test_mode, live key in live_mode). Backend only. */
  @IsString()
  @IsOptional()
  DODO_PAYMENTS_API_KEY?: string;

  /** Dodo webhook signing secret (Standard Webhooks, usually starts with whsec_). */
  @IsString()
  @IsOptional()
  DODO_PAYMENTS_WEBHOOK_KEY?: string;

  /** test_mode (https://test.dodopayments.com) or live_mode (https://live.dodopayments.com). */
  @IsIn(['test_mode', 'live_mode'])
  @IsOptional()
  DODO_PAYMENTS_ENVIRONMENT: 'test_mode' | 'live_mode' = 'test_mode';

  /** Dodo product used for every order: one-time, INR, pay-what-you-want (see pnpm dodo:setup). */
  @IsString()
  @IsOptional()
  DODO_ORDER_PRODUCT_ID?: string;

  /** Minutes after which an unpaid Dodo checkout is marked expired (the order stays payable). */
  @IsNumber()
  @IsOptional()
  DODO_CHECKOUT_EXPIRY_MINUTES?: number;

  /** Public https base of this backend, without /api/v1. Dodo returns customers here. */
  @Matches(/^https?:\/\/[^\s/]+(\/[^\s]*)?$/, { message: 'PUBLIC_API_BASE_URL must be an http(s) URL' })
  @IsOptional()
  PUBLIC_API_BASE_URL?: string;

  /** Legacy (Razorpay): only for payments and refunds started before the switch to Dodo. */
  @IsString()
  @IsOptional()
  RAZORPAY_KEY_ID?: string;

  @IsString()
  @IsOptional()
  RAZORPAY_KEY_SECRET?: string;

  @IsString()
  @IsOptional()
  RAZORPAY_WEBHOOK_SECRET?: string;

  @IsEnum(['test', 'live'])
  @IsOptional()
  RAZORPAY_MODE: 'test' | 'live' = 'test';

  /**
   * Google Routes API key for authoritative road-distance routing and matrix computation.
   * Server-only: restrict by server IP / API permissions and never expose to client bundles.
   */
  @IsString()
  @IsOptional()
  GOOGLE_ROUTES_API_KEY?: string;

  /**
   * Google Maps server key for Places (New) autocomplete/details and reverse geocoding.
   * Server-only: falls back to GOOGLE_ROUTES_API_KEY when omitted; never expose to clients.
   */
  @IsString()
  @IsOptional()
  GOOGLE_MAPS_API_KEY?: string;

  /**
   * Primary routing provider ('google' by default).
   */
  @IsString()
  @IsOptional()
  ROUTING_PROVIDER: string = 'google';

  /**
   * Timeout in milliseconds for external routing requests (default: 3000ms).
   */
  @IsNumber()
  @IsOptional()
  ROUTING_TIMEOUT_MS: number = 3000;

  /**
   * Time-to-live in seconds for static point-to-point route cache entries (default: 3600s).
   */
  @IsNumber()
  @IsOptional()
  ROUTING_CACHE_TTL_SECONDS: number = 3600;

  /**
   * Maximum capacity for the in-memory LRU routing cache (default: 2000 entries).
   */
  @IsNumber()
  @IsOptional()
  ROUTING_CACHE_MAX_ENTRIES: number = 2000;

  /**
   * Minutes a paid order may wait in 'placed' before it is auto-cancelled and refunded because
   * the restaurant never accepted it (default 10). Set 0 to disable.
   */
  @IsNumber()
  @IsOptional()
  RESTAURANT_ACCEPT_TIMEOUT_MINUTES: number = 10;

  /** PostgreSQL connection pool size (default 10). Keep it under the database/pooler limit. */
  @IsNumber()
  @IsOptional()
  DB_POOL_MAX: number = 10;

  /**
   * Explicit Express reverse-proxy setting ('false', hop count '1'..'5', 'loopback', or trusted proxy IPs/CIDRs).
   * Blanket 'true' is rejected so untrusted X-Forwarded-For headers cannot bypass rate limits.
   */
  @IsString()
  @IsOptional()
  TRUST_PROXY?: string;
}

export function parseJwtDurationSeconds(raw: string): number | null {
  const trimmed = raw.trim();
  const match = /^(\d+)(s|m|h|d)?$/i.exec(trimmed);
  if (!match) return null;
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = (match[2] || 's').toLowerCase();
  const multipliers: Record<string, number> = {
    s: 1,
    m: 60,
    h: 3600,
    d: 86400,
  };
  return amount * multipliers[unit];
}

function isLocalhostHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return lower === 'localhost' || lower === '127.0.0.1' || lower === '[::1]';
}

export function validate(config: Record<string, unknown>) {
  if (config.NODE_ENV === undefined || config.NODE_ENV === null || String(config.NODE_ENV).trim() === '') {
    throw new Error(
      "[Fleet24 Backend Startup Error] NODE_ENV is not set. Set NODE_ENV=production on servers " +
        "(or NODE_ENV=development on your own machine). It has no default on purpose: falling back to " +
        'development would enable the development login shortcuts.',
    );
  }

  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: true,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const errorDetails = errors
      .map((err) => {
        const constraints = Object.values(err.constraints || {}).join(', ');
        return `Field '${err.property}': ${constraints}`;
      })
      .join('; ');

    throw new Error(
      `[Fleet24 Backend Startup Error] Environment configuration validation failed: ${errorDetails}`,
    );
  }

  const jwtDurationSec = parseJwtDurationSeconds(validatedConfig.JWT_ACCESS_EXPIRY);
  if (jwtDurationSec === null) {
    throw new Error(
      `[Fleet24 Backend Startup Error] JWT_ACCESS_EXPIRY '${validatedConfig.JWT_ACCESS_EXPIRY}' must be a valid duration such as '15m' or '900s'.`,
    );
  }

  const corsOrigins = parseCorsOrigins(validatedConfig.CORS_ORIGINS);
  validatedConfig.CORS_ORIGINS = corsOrigins.join(',') || undefined;

  // Validate reverse-proxy topology eagerly (rejects blanket TRUST_PROXY=true)
  parseTrustProxySetting(validatedConfig.TRUST_PROXY);

  if (validatedConfig.NODE_ENV === Environment.Production) {
    const missing: string[] = [];
    if (!validatedConfig.JWT_ACCESS_SECRET || validatedConfig.JWT_ACCESS_SECRET.trim().length < 32) {
      missing.push('JWT_ACCESS_SECRET (at least 32 characters)');
    }
    if (jwtDurationSec > 3600) {
      missing.push("JWT_ACCESS_EXPIRY (must be <= 1h such as '15m' in production)");
    }
    if (!validatedConfig.ENCRYPTION_KEY || validatedConfig.ENCRYPTION_KEY.trim().length < 32) {
      missing.push('ENCRYPTION_KEY (64 hex chars or at least 32 characters)');
    } else if (
      validatedConfig.JWT_ACCESS_SECRET &&
      validatedConfig.ENCRYPTION_KEY.trim() === validatedConfig.JWT_ACCESS_SECRET.trim()
    ) {
      missing.push('ENCRYPTION_KEY (must be distinct from JWT_ACCESS_SECRET)');
    }
    if (validatedConfig.ALLOW_DEV_AUTH_BYPASS === 'true') {
      missing.push("ALLOW_DEV_AUTH_BYPASS (must be 'false' or unset in production)");
    }
    if (!validatedConfig.DODO_PAYMENTS_API_KEY) missing.push('DODO_PAYMENTS_API_KEY');
    if (!validatedConfig.DODO_PAYMENTS_WEBHOOK_KEY) missing.push('DODO_PAYMENTS_WEBHOOK_KEY');
    if (!validatedConfig.DODO_ORDER_PRODUCT_ID) missing.push('DODO_ORDER_PRODUCT_ID');
    if (!validatedConfig.PUBLIC_API_BASE_URL?.startsWith('https://')) {
      missing.push('PUBLIC_API_BASE_URL (https)');
    }
    // Razorpay is optional now. If its keys are still set (to finish legacy payments), its
    // webhook secret must be set too, or legacy webhooks could not be verified.
    if (validatedConfig.RAZORPAY_KEY_ID && !validatedConfig.RAZORPAY_WEBHOOK_SECRET) {
      missing.push('RAZORPAY_WEBHOOK_SECRET (Razorpay keys are set)');
    }
    if (validatedConfig.SMS_PROVIDER !== 'msg91') {
      missing.push("SMS_PROVIDER='msg91' (mock SMS is disabled in production)");
    } else {
      if (!validatedConfig.MSG91_AUTH_KEY?.trim()) missing.push('MSG91_AUTH_KEY');
      if (!validatedConfig.MSG91_FLOW_ID?.trim()) missing.push('MSG91_FLOW_ID');
    }
    if (!validatedConfig.GOOGLE_ROUTES_API_KEY?.trim()) {
      missing.push('GOOGLE_ROUTES_API_KEY');
    }
    if (!validatedConfig.CORS_ORIGINS) {
      missing.push('CORS_ORIGINS');
    } else if (corsOrigins.some((o) => isLocalhostHostname(new URL(o).hostname))) {
      missing.push('CORS_ORIGINS (must not include localhost/loopback in production)');
    }
    if (validatedConfig.PUBLIC_API_URL?.trim()) {
      try {
        const apiUrl = new URL(validatedConfig.PUBLIC_API_URL.trim());
        if (apiUrl.protocol !== 'https:' || isLocalhostHostname(apiUrl.hostname)) {
          missing.push('PUBLIC_API_URL (must be https:// and non-localhost in production)');
        }
      } catch {
        missing.push('PUBLIC_API_URL (invalid URL)');
      }
    }
    if (!validatedConfig.PAYMENT_RETURN_URL_ALLOWLIST?.trim()) {
      missing.push('PAYMENT_RETURN_URL_ALLOWLIST');
    } else {
      const returnEntries = validatedConfig.PAYMENT_RETURN_URL_ALLOWLIST
        .split(',')
        .map((e) => e.trim())
        .filter(Boolean);
      const hasInvalidReturn =
        returnEntries.length === 0 ||
        returnEntries.some((entry) => {
          if (entry.endsWith('://')) {
            return entry === 'http://' || entry === 'https://' || entry === 'exp://' || entry === 'exps://';
          }
          try {
            const u = new URL(entry);
            return u.protocol !== 'https:' || isLocalhostHostname(u.hostname);
          } catch {
            return true;
          }
        });
      if (hasInvalidReturn) {
        missing.push(
          'PAYMENT_RETURN_URL_ALLOWLIST (must list valid https:// origins or custom app schemes like fleet24://)',
        );
      }
    }
    const rawGoogleIds = [
      validatedConfig.GOOGLE_CLIENT_IDS || '',
      validatedConfig.GOOGLE_CLIENT_ID || '',
    ]
      .join(',')
      .split(',')
      .map((s) => s.trim().replace(/^["']|["']$/g, ''))
      .filter(Boolean);
    if (rawGoogleIds.length === 0) {
      missing.push('GOOGLE_CLIENT_IDS');
    } else if (rawGoogleIds.some((id) => !id.endsWith('.apps.googleusercontent.com'))) {
      missing.push('GOOGLE_CLIENT_IDS (each client ID must end with .apps.googleusercontent.com)');
    }
    if (missing.length > 0) {
      throw new Error(
        `[Fleet24 Backend Startup Error] Refusing to start in production. Missing or weak: ${missing.join(', ')}`,
      );
    }
  } else {
    if (validatedConfig.SMS_PROVIDER === 'msg91') {
      const missingMsg91: string[] = [];
      if (!validatedConfig.MSG91_AUTH_KEY?.trim()) missingMsg91.push('MSG91_AUTH_KEY');
      if (!validatedConfig.MSG91_FLOW_ID?.trim()) missingMsg91.push('MSG91_FLOW_ID');
      if (missingMsg91.length > 0) {
        throw new Error(
          `[Fleet24 Backend Startup Error] SMS_PROVIDER=msg91 requires: ${missingMsg91.join(', ')}`,
        );
      }
    }
    if (!validatedConfig.JWT_ACCESS_SECRET) {
      // Never sign tokens with a secret that is published in source code. Derive a per-installation
      // dev secret from DATABASE_URL so it stays stable across dev-server restarts.
      validatedConfig.JWT_ACCESS_SECRET = createHash('sha256')
        .update(`fleet24-dev-jwt:${validatedConfig.DATABASE_URL}`)
        .digest('hex');
    }
  }

  const hasRazorpayKey = Boolean(validatedConfig.RAZORPAY_KEY_ID?.trim());
  const hasRazorpaySecret = Boolean(validatedConfig.RAZORPAY_KEY_SECRET?.trim());
  if (hasRazorpayKey !== hasRazorpaySecret) {
    throw new Error(
      '[Fleet24 Backend Startup Error] RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET must both be set together.',
    );
  }
  if (hasRazorpayKey) {
    const expectedPrefix = validatedConfig.RAZORPAY_MODE === 'live' ? 'rzp_live_' : 'rzp_test_';
    if (!validatedConfig.RAZORPAY_KEY_ID!.startsWith(expectedPrefix)) {
      throw new Error(
        `[Fleet24 Backend Startup Error] RAZORPAY_KEY_ID does not match RAZORPAY_MODE=${validatedConfig.RAZORPAY_MODE} (expected prefix '${expectedPrefix}').`,
      );
    }
  }

  return validatedConfig;
}

/**
 * Names of the development-only login shortcuts active for this environment (empty outside
 * development). Logged loudly at startup so a server accidentally running in development mode
 * is noticed immediately.
 */
export function activeDevLoginShortcuts(env: {
  NODE_ENV?: string;
  ALLOW_DEV_AUTH_BYPASS?: string;
  DEV_FIXED_OTP?: string;
}): string[] {
  if (env.NODE_ENV !== Environment.Development) return [];
  const active: string[] = [];
  if (env.DEV_FIXED_OTP) active.push(`DEV_FIXED_OTP (every phone OTP is ${env.DEV_FIXED_OTP})`);
  if (isDevAuthBypassEnabled(env)) {
    active.push('ALLOW_DEV_AUTH_BYPASS (OTP 123456/000000 and the mock Google token log anyone in)');
  }
  return active;
}

/** True only for an explicit development opt-in; never true in production, test or when NODE_ENV is unset. */
export function isDevAuthBypassEnabled(env: { NODE_ENV?: string; ALLOW_DEV_AUTH_BYPASS?: string }): boolean {
  return env.NODE_ENV === Environment.Development && env.ALLOW_DEV_AUTH_BYPASS === 'true';
}
