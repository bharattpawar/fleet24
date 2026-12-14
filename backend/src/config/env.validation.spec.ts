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

  it('lists only the master OTP bypass (not the fixed OTP) when a real SMS provider is used', () => {
    const active = activeDevLoginShortcuts({
      NODE_ENV: 'development',
      ALLOW_DEV_AUTH_BYPASS: 'true',
      DEV_FIXED_OTP: '123456',
      SMS_PROVIDER: 'msg91',
    });
    expect(active).toHaveLength(1);
    expect(active[0]).toContain('ALLOW_DEV_AUTH_BYPASS');
    expect(active.join(' ')).not.toContain('DEV_FIXED_OTP');
  });

  it('lists nothing in development when no bypass is configured, even with a real SMS provider', () => {
    expect(activeDevLoginShortcuts({ NODE_ENV: 'development', SMS_PROVIDER: 'msg91' })).toEqual([]);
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
      BUSINESS_NAME: 'Fleet24 Test Business',
      SUPPORT_EMAIL: 'support@example.com',
      PUBLIC_API_URL: 'https://api.example.com',
      JWT_ACCESS_SECRET: 'x'.repeat(40),
      JWT_ACCESS_EXPIRY: '15m',
      ENCRYPTION_KEY: 'y'.repeat(40),
      SMS_PROVIDER: 'msg91',
      MSG91_AUTH_KEY: 'msg91_auth_key',
      MSG91_OTP_TEMPLATE_ID: 'tpl_sendotp_123',
      GOOGLE_ROUTES_API_KEY: 'server_routes_key_123',
      PAYMENT_RETURN_URL_ALLOWLIST: 'fleet24://,https://app.fleet24.in',
      RAZORPAY_KEY_ID: 'rzp_live_example',
      RAZORPAY_KEY_SECRET: 'razorpay_example_secret',
      RAZORPAY_WEBHOOK_SECRET: 'razorpay_example_webhook_secret',
      RAZORPAY_MODE: 'live',
      CORS_ORIGINS: 'https://admin.fleet24.in',
      GOOGLE_CLIENT_IDS: 'web.apps.googleusercontent.com',
    };

    it('starts when every required secret is set', () => {
      expect(() => validate(complete)).not.toThrow();
    });

    it.each([
      ['BUSINESS_NAME', undefined],
      ['SUPPORT_EMAIL', undefined],
      ['PUBLIC_API_URL', undefined],
      ['JWT_ACCESS_SECRET', undefined],
      ['JWT_ACCESS_SECRET', 'too-short'],
      ['JWT_ACCESS_EXPIRY', '30d'],
      ['ENCRYPTION_KEY', undefined],
      ['ENCRYPTION_KEY', 'too-short'],
      ['ENCRYPTION_KEY', 'x'.repeat(40)],
      ['ALLOW_DEV_AUTH_BYPASS', 'true'],
      ['DEV_FIXED_OTP', '123456'],
      ['DEV_RELAXED_DISPATCH', 'true'],
      ['SMS_PROVIDER', undefined],
      ['SMS_PROVIDER', 'mock'],
      ['MSG91_AUTH_KEY', undefined],
      ['MSG91_OTP_TEMPLATE_ID', undefined],
      ['GOOGLE_ROUTES_API_KEY', undefined],
      ['PAYMENT_RETURN_URL_ALLOWLIST', undefined],
      ['PAYMENT_RETURN_URL_ALLOWLIST', 'exp://,http://localhost:8081'],
      ['RAZORPAY_KEY_ID', undefined],
      ['RAZORPAY_KEY_SECRET', undefined],
      ['RAZORPAY_WEBHOOK_SECRET', undefined],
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

  it('rejects an unknown MSG91_API_MODE', () => {
    expect(() =>
      validate({ DATABASE_URL: 'postgresql://localhost:5432/test', NODE_ENV: 'development', MSG91_API_MODE: 'bogus' }),
    ).toThrow('MSG91_API_MODE');
  });

  it('requires MSG91_FLOW_ID instead of the SendOTP template id in flow mode', () => {
    const base = {
      DATABASE_URL: 'postgresql://localhost:5432/test',
      SMS_PROVIDER: 'msg91',
      NODE_ENV: 'development',
      MSG91_AUTH_KEY: 'key',
    };
    expect(() => validate({ ...base, MSG91_API_MODE: 'flow' })).toThrow(/MSG91_FLOW_ID/);
    expect(() => validate({ ...base, MSG91_API_MODE: 'flow', MSG91_FLOW_ID: 'flow_1' })).not.toThrow();
    expect(() => validate({ ...base, MSG91_OTP_TEMPLATE_ID: 'tpl_1' })).not.toThrow();
  });

  it('rejects SMS_PROVIDER=msg91 in development when MSG91_AUTH_KEY or MSG91_OTP_TEMPLATE_ID is missing', () => {
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        SMS_PROVIDER: 'msg91',
        NODE_ENV: 'development',
      }),
    ).toThrow(/MSG91_AUTH_KEY, MSG91_OTP_TEMPLATE_ID/);
  });

  it('rejects mismatched RAZORPAY_KEY_ID prefix and RAZORPAY_MODE', () => {
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        RAZORPAY_MODE: 'live',
        NODE_ENV: 'development',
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
        NODE_ENV: 'development',
      }),
    ).toThrow(/X-Forwarded-For/);
    expect(() =>
      validate({
        DATABASE_URL: 'postgresql://localhost:5432/test',
        TRUST_PROXY: '1',
        NODE_ENV: 'development',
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
