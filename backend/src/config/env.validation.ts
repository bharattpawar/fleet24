// Decorator type metadata must be available before the class below is defined, whichever file
// imports this one first (implicit conversion of PORT and other numbers depends on it).
import 'reflect-metadata';
import { parseCorsOrigins } from './cors-origins';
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

  @IsString()
  @IsOptional()
  JWT_ACCESS_EXPIRY: string = '15m';

  @IsNumber()
  @IsOptional()
  JWT_REFRESH_EXPIRY_DAYS: number = 30;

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

  /** Fixed 6-digit OTP for local testing. Honoured only when NODE_ENV=development. */
  @IsOptional()
  @Matches(/^\d{6}$/, { message: 'DEV_FIXED_OTP must be exactly 6 digits' })
  DEV_FIXED_OTP?: string;

  @IsString()
  @IsOptional()
  SMS_PROVIDER: string = 'mock'; // 'mock' | 'twilio' | 'msg91'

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

  @IsString()
  @IsOptional()
  RAZORPAY_MODE: string = 'test';

  /**
   * Google Routes API key for authoritative road-distance routing and matrix computation.
   * Configured locally via backend environment. Optional for development/testing without live routes.
   */
  @IsString()
  @IsOptional()
  GOOGLE_ROUTES_API_KEY?: string;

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

  const corsOrigins = parseCorsOrigins(validatedConfig.CORS_ORIGINS);
  validatedConfig.CORS_ORIGINS = corsOrigins.join(',') || undefined;

  if (validatedConfig.NODE_ENV === Environment.Production) {
    const missing: string[] = [];
    if (!validatedConfig.JWT_ACCESS_SECRET || validatedConfig.JWT_ACCESS_SECRET.length < 32) {
      missing.push('JWT_ACCESS_SECRET (at least 32 characters)');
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
    if (!validatedConfig.CORS_ORIGINS) missing.push('CORS_ORIGINS');
    if (!validatedConfig.GOOGLE_CLIENT_IDS && !validatedConfig.GOOGLE_CLIENT_ID) {
      missing.push('GOOGLE_CLIENT_IDS');
    }
    if (missing.length > 0) {
      throw new Error(
        `[Fleet24 Backend Startup Error] Refusing to start in production. Missing or weak: ${missing.join(', ')}`,
      );
    }
  } else if (!validatedConfig.JWT_ACCESS_SECRET) {
    // Never sign tokens with a secret that is published in source code. Derive a per-installation
    // dev secret from DATABASE_URL so it stays stable across dev-server restarts.
    validatedConfig.JWT_ACCESS_SECRET = createHash('sha256')
      .update(`fleet24-dev-jwt:${validatedConfig.DATABASE_URL}`)
      .digest('hex');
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
