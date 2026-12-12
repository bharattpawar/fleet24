import 'reflect-metadata';
import { validate, Environment, isDevAuthBypassEnabled, activeDevLoginShortcuts } from './env.validation';

describe('Environment Validation', () => {
  it('refuses to start without NODE_ENV instead of defaulting to development', () => {
    for (const value of [undefined, '', '  ']) {
      expect(() => validate({ DATABASE_URL: 'postgresql://localhost:5432/a', NODE_ENV: value })).toThrow(
        'NODE_ENV is not set',
      );
    }
  });

  it('accepts only a 6-digit DEV_FIXED_OTP', () => {
    const base = { DATABASE_URL: 'postgresql://localhost:5432/a', NODE_ENV: 'development' };
    expect(validate({ ...base, DEV_FIXED_OTP: '123456' }).DEV_FIXED_OTP).toBe('123456');
    expect(() => validate({ ...base, DEV_FIXED_OTP: '1234' })).toThrow('DEV_FIXED_OTP must be exactly 6 digits');
  });

  it('lists active development login shortcuts only in development', () => {
    expect(activeDevLoginShortcuts({ NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'true', DEV_FIXED_OTP: '123456' })).toHaveLength(2);
    expect(activeDevLoginShortcuts({ NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'false' })).toEqual([]);
    expect(activeDevLoginShortcuts({ NODE_ENV: 'production', ALLOW_DEV_AUTH_BYPASS: 'true', DEV_FIXED_OTP: '123456' })).toEqual([]);
  });

  it('should validate valid configuration and apply defaults', () => {
    const config = {
      DATABASE_URL: 'postgresql://postgres:secret@localhost:5432/fleet24_test',
      NODE_ENV: 'development',
    };

    const validated = validate(config);
    expect(validated.DATABASE_URL).toBe(config.DATABASE_URL);
    expect(validated.NODE_ENV).toBe(Environment.Development);
    expect(validated.PORT).toBe(4000);
    expect(validated.CORS_ORIGINS).toBeUndefined();
  });

  it('never falls back to a JWT secret published in source code', () => {
    const validated = validate({ DATABASE_URL: 'postgresql://localhost:5432/a', NODE_ENV: 'development' });
    expect(validated.JWT_ACCESS_SECRET).toHaveLength(64);
    expect(validated.JWT_ACCESS_SECRET).not.toContain('fleet24_dev');
    // Stable per installation, different across installations
    expect(validate({ DATABASE_URL: 'postgresql://localhost:5432/a', NODE_ENV: 'development' }).JWT_ACCESS_SECRET).toBe(
      validated.JWT_ACCESS_SECRET,
    );
    expect(validate({ DATABASE_URL: 'postgresql://localhost:5432/b', NODE_ENV: 'development' }).JWT_ACCESS_SECRET).not.toBe(
      validated.JWT_ACCESS_SECRET,
    );
  });

  describe('production secrets', () => {
    const complete = {
      DATABASE_URL: 'postgresql://db/prod',
      NODE_ENV: 'production',
      JWT_ACCESS_SECRET: 'x'.repeat(40),
      JWT_ACCESS_EXPIRY: '15m',
      ENCRYPTION_KEY: 'y'.repeat(40),
      SMS_PROVIDER: 'msg91',
      MSG91_AUTH_KEY: 'msg91_auth_key',
      MSG91_FLOW_ID: 'flow_123',
      GOOGLE_ROUTES_API_KEY: 'server_routes_key_123',
      PAYMENT_RETURN_URL_ALLOWLIST: 'fleet24://,https://app.fleet24.in',
      DODO_PAYMENTS_API_KEY: 'dodo_test_key',
      DODO_PAYMENTS_WEBHOOK_KEY: 'whsec_test',
      DODO_ORDER_PRODUCT_ID: 'pdt_test',
      PUBLIC_API_BASE_URL: 'https://api.fleet24.in',
      CORS_ORIGINS: 'https://admin.fleet24.in',
      GOOGLE_CLIENT_IDS: 'web.apps.googleusercontent.com',
    };

    it('starts when every required secret is set', () => {
      expect(() => validate(complete)).not.toThrow();
    });

    it('no longer needs Razorpay, but needs its webhook secret while Razorpay keys are kept', () => {
      expect(() => validate(complete)).not.toThrow();
      expect(() => validate({ ...complete, RAZORPAY_KEY_ID: 'rzp_live_x' })).toThrow('RAZORPAY_WEBHOOK_SECRET');
      expect(() => validate({ ...complete, RAZORPAY_KEY_ID: 'rzp_live_x', RAZORPAY_WEBHOOK_SECRET: 's' })).not.toThrow();
    });

    it('rejects an unknown Dodo environment', () => {
      expect(() => validate({ ...complete, DODO_PAYMENTS_ENVIRONMENT: 'sandbox' })).toThrow('DODO_PAYMENTS_ENVIRONMENT');
    });

    it.each([
      ['JWT_ACCESS_SECRET', undefined],
      ['JWT_ACCESS_SECRET', 'too-short'],
      ['JWT_ACCESS_EXPIRY', '30d'],
      ['ENCRYPTION_KEY', undefined],
      ['ENCRYPTION_KEY', 'too-short'],
      ['ENCRYPTION_KEY', 'x'.repeat(40)],
      ['ALLOW_DEV_AUTH_BYPASS', 'true'],
      ['SMS_PROVIDER', undefined],
      ['SMS_PROVIDER', 'mock'],
      ['MSG91_AUTH_KEY', undefined],
      ['MSG91_FLOW_ID', undefined],
      ['GOOGLE_ROUTES_API_KEY', undefined],
      ['PAYMENT_RETURN_URL_ALLOWLIST', undefined],
      ['PAYMENT_RETURN_URL_ALLOWLIST', 'exp://,http://localhost:8081'],
      ['DODO_PAYMENTS_API_KEY', undefined],
      ['DODO_PAYMENTS_WEBHOOK_KEY', undefined],
      ['DODO_ORDER_PRODUCT_ID', undefined],
      ['PUBLIC_API_BASE_URL', undefined],
      ['PUBLIC_API_BASE_URL', 'http://api.fleet24.in'],
      ['CORS_ORIGINS', undefined],
      ['CORS_ORIGINS', 'http://localhost:3001'],
      ['GOOGLE_CLIENT_IDS', undefined],
      ['GOOGLE_CLIENT_IDS', 'not-a-google-client-id'],
    ])('refuses to start when %s is %p', (key, value) => {
      const config: Record<string, unknown> = { ...complete, [key]: value };
      if (value === undefined) delete config[key];
      expect(() => validate(config)).toThrow(/Refusing to start in production.*/);
      expect(() => validate(config)).toThrow(key);
    });
  });

  it('rejects SMS_PROVIDER=msg91 in development when MSG91_AUTH_KEY or MSG91_FLOW_ID is missing', () => {
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SMS_PROVIDER: 'msg91',
      }),
    ).toThrow(/MSG91_AUTH_KEY, MSG91_FLOW_ID/);
  });

  it('rejects mismatched RAZORPAY_KEY_ID prefix and RAZORPAY_MODE', () => {
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        RAZORPAY_MODE: 'live',
        RAZORPAY_KEY_ID: 'rzp_test_abc',
        RAZORPAY_KEY_SECRET: 'secret',
      }),
    ).toThrow(/RAZORPAY_KEY_ID does not match RAZORPAY_MODE=live/);
  });

  it('rejects blanket TRUST_PROXY=true and accepts hop count 1', () => {
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        TRUST_PROXY: 'true',
      }),
    ).toThrow(/X-Forwarded-For/);
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        TRUST_PROXY: '1',
      }),
    ).not.toThrow();
  });

  describe('isDevAuthBypassEnabled', () => {
    it('is enabled only for an explicit development opt-in', () => {
      expect(isDevAuthBypassEnabled({ NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'true' })).toBe(true);
      expect(isDevAuthBypassEnabled({ NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'false' })).toBe(false);
      expect(isDevAuthBypassEnabled({ NODE_ENV: 'development' })).toBe(false);
      expect(isDevAuthBypassEnabled({ ALLOW_DEV_AUTH_BYPASS: 'true' })).toBe(false);
      expect(isDevAuthBypassEnabled({ NODE_ENV: 'test', ALLOW_DEV_AUTH_BYPASS: 'true' })).toBe(false);
      expect(isDevAuthBypassEnabled({ NODE_ENV: 'production', ALLOW_DEV_AUTH_BYPASS: 'true' })).toBe(false);
    });
  });

  it('should throw an error when DATABASE_URL is missing', () => {
    const config = {};
    expect(() => validate(config)).toThrow('[Fleet24 Backend Startup Error]');
  });

  it('should throw an error when NODE_ENV is invalid', () => {
    const config = {
      DATABASE_URL: 'postgresql://localhost:5432/test',
      NODE_ENV: 'invalid_env',
    };
    expect(() => validate(config)).toThrow('[Fleet24 Backend Startup Error]');
  });
});
