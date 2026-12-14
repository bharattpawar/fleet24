import 'reflect-metadata';
import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Msg91SmsProvider, formatMsg91IndianMobile } from './msg91-sms.provider';

describe('Msg91SmsProvider', () => {
  const originalFetch = global.fetch;

  const makeConfig = (overrides: Record<string, unknown> = {}) => {
    const map: Record<string, unknown> = {
      MSG91_API_MODE: 'flow',
      MSG91_AUTH_KEY: 'msg91-secret-auth-key',
      MSG91_FLOW_ID: 'flow_123456',
      MSG91_SENDER_ID: 'FLT24I',
      MSG91_OTP_VARIABLE: 'otp',
      MSG91_TIMEOUT_MS: 8000,
      ...overrides,
    };
    return {
      get: jest.fn((key: string, fallback?: unknown) =>
        map[key] !== undefined ? map[key] : fallback,
      ),
    } as unknown as ConfigService;
  };

  afterEach(() => {
    global.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  describe('formatMsg91IndianMobile', () => {
    it('normalizes 10-digit, leading-0, +91, 91, and spaced Indian numbers to 91XXXXXXXXXX', () => {
      expect(formatMsg91IndianMobile('9876543210')).toBe('919876543210');
      expect(formatMsg91IndianMobile('09876543210')).toBe('919876543210');
      expect(formatMsg91IndianMobile('+919876543210')).toBe('919876543210');
      expect(formatMsg91IndianMobile('919876543210')).toBe('919876543210');
      expect(formatMsg91IndianMobile('+91 98765-43210')).toBe('919876543210');
    });

    it('rejects invalid numbers', () => {
      expect(() => formatMsg91IndianMobile('1234567890')).toThrow();
      expect(() => formatMsg91IndianMobile('98765')).toThrow();
    });
  });

  it('dispatches Flow API v5 request with configured template, sender, and OTP variable', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'success', request_id: 'req_abc123' }),
    });
    global.fetch = fetchMock as any;

    const provider = new Msg91SmsProvider(makeConfig({ MSG91_OTP_VARIABLE: 'VAR1' }));
    const logSpy = jest.spyOn((provider as any).logger, 'log').mockImplementation();

    const result = await provider.sendOtp('+919876543210', '654321');
    expect(result).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('https://control.msg91.com/api/v5/flow');
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      authkey: 'msg91-secret-auth-key',
      'content-type': 'application/json',
      accept: 'application/json',
    });
    expect(JSON.parse(init.body)).toEqual({
      template_id: 'flow_123456',
      sender: 'FLT24I',
      recipients: [{ mobiles: '919876543210', VAR1: '654321' }],
    });

    // Ensure logs never expose the auth key or plaintext OTP
    const loggedText = logSpy.mock.calls.flat().join(' ');
    expect(loggedText).not.toContain('msg91-secret-auth-key');
    expect(loggedText).not.toContain('654321');
    expect(loggedText).not.toContain('9876543210');
  });

  it('omits sender when MSG91_SENDER_ID is not set', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'success', request_id: 'req_no_sender' }),
    });
    global.fetch = fetchMock as any;

    const provider = new Msg91SmsProvider(makeConfig({ MSG91_SENDER_ID: '' }));
    await provider.sendOtp('9876543210', '112233');

    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body).not.toHaveProperty('sender');
    expect(body).not.toHaveProperty('DLT_TE_ID');
    expect(body.recipients[0]).toEqual({ mobiles: '919876543210', otp: '112233' });
  });

  it('includes DLT_TE_ID in Flow API v5 payload when MSG91_DLT_TE_ID is configured', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'success', request_id: 'req_dlt_1' }),
    });
    global.fetch = fetchMock as any;

    const provider = new Msg91SmsProvider(makeConfig({ MSG91_DLT_TE_ID: '1707169999999999999' }));
    await provider.sendOtp('09876543210', '445566');

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      template_id: 'flow_123456',
      sender: 'FLT24I',
      DLT_TE_ID: '1707169999999999999',
      recipients: [{ mobiles: '919876543210', otp: '445566' }],
    });
  });

  it('throws ServiceUnavailableException when credentials are missing without calling fetch', async () => {
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;

    const provider = new Msg91SmsProvider(makeConfig({ MSG91_AUTH_KEY: '' }));
    await expect(provider.sendOtp('+919876543210', '123456')).rejects.toThrow(
      ServiceUnavailableException,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('throws ServiceUnavailableException when MSG91 returns an error payload or non-200', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'error', message: 'Invalid template id' }),
    }) as any;

    const provider = new Msg91SmsProvider(makeConfig());
    jest.spyOn((provider as any).logger, 'error').mockImplementation();

    await expect(provider.sendOtp('+919876543210', '123456')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('throws ServiceUnavailableException on network timeout or rejection', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('ETIMEDOUT')) as any;

    const provider = new Msg91SmsProvider(makeConfig());
    jest.spyOn((provider as any).logger, 'error').mockImplementation();

    await expect(provider.sendOtp('+919876543210', '123456')).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  describe('SendOTP mode (MSG91_API_MODE=sendotp)', () => {
    const sendOtpConfig = (overrides: Record<string, unknown> = {}) =>
      makeConfig({
        MSG91_API_MODE: 'sendotp',
        MSG91_OTP_TEMPLATE_ID: 'tpl_sendotp_1',
        OTP_EXPIRY_SECONDS: 600,
        ...overrides,
      });

    const okResponse = {
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ type: 'success', message: 'req-1' }),
    };

    it('sends our own OTP through the SendOTP API with the template and validity', async () => {
      const fetchMock = jest.fn().mockResolvedValue(okResponse);
      global.fetch = fetchMock as any;

      const provider = new Msg91SmsProvider(sendOtpConfig());
      const logSpy = jest.spyOn((provider as any).logger, 'log').mockImplementation();

      await expect(provider.sendOtp('+91 98765-43210', '654321')).resolves.toBe(true);

      const [url, init] = fetchMock.mock.calls[0];
      const parsed = new URL(url);
      expect(`${parsed.origin}${parsed.pathname}`).toBe('https://control.msg91.com/api/v5/otp');
      expect(parsed.searchParams.get('template_id')).toBe('tpl_sendotp_1');
      expect(parsed.searchParams.get('mobile')).toBe('919876543210');
      expect(parsed.searchParams.get('otp')).toBe('654321');
      expect(parsed.searchParams.get('otp_expiry')).toBe('10');
      expect(parsed.searchParams.get('authkey')).toBeNull();
      expect(url).not.toContain('msg91-secret-auth-key');
      expect(init.method).toBe('POST');
      expect(init.headers).toMatchObject({ authkey: 'msg91-secret-auth-key' });

      const loggedText = logSpy.mock.calls.flat().join(' ');
      expect(loggedText).not.toContain('msg91-secret-auth-key');
      expect(loggedText).not.toContain('654321');
      expect(loggedText).not.toContain('9876543210');
    });

    it('rounds the validity up to whole minutes and never below 1', async () => {
      const fetchMock = jest.fn().mockResolvedValue(okResponse);
      global.fetch = fetchMock as any;

      await new Msg91SmsProvider(sendOtpConfig({ OTP_EXPIRY_SECONDS: 90 })).sendOtp('9876543210', '111111');
      await new Msg91SmsProvider(sendOtpConfig({ OTP_EXPIRY_SECONDS: 30 })).sendOtp('9876543210', '111111');

      expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get('otp_expiry')).toBe('2');
      expect(new URL(fetchMock.mock.calls[1][0]).searchParams.get('otp_expiry')).toBe('1');
    });

    it('does not use the Flow API or the flow id', async () => {
      const fetchMock = jest.fn().mockResolvedValue(okResponse);
      global.fetch = fetchMock as any;

      await new Msg91SmsProvider(sendOtpConfig({ MSG91_FLOW_ID: 'flow_should_be_ignored' })).sendOtp(
        '9876543210',
        '222222',
      );

      expect(fetchMock.mock.calls[0][0]).not.toContain('/flow');
      expect(fetchMock.mock.calls[0][0]).not.toContain('flow_should_be_ignored');
    });

    it('fails without calling fetch when the template id or auth key is missing', async () => {
      const fetchMock = jest.fn();
      global.fetch = fetchMock as any;

      for (const missing of [{ MSG91_OTP_TEMPLATE_ID: '' }, { MSG91_AUTH_KEY: '' }]) {
        const provider = new Msg91SmsProvider(sendOtpConfig(missing));
        jest.spyOn((provider as any).logger, 'error').mockImplementation();
        await expect(provider.sendOtp('9876543210', '333333')).rejects.toThrow(ServiceUnavailableException);
      }
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('never reports success when MSG91 returns an error body, even with HTTP 200', async () => {
      global.fetch = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ type: 'error', message: 'IPBlocked' }),
      }) as any;

      const provider = new Msg91SmsProvider(sendOtpConfig());
      jest.spyOn((provider as any).logger, 'error').mockImplementation();

      await expect(provider.sendOtp('9876543210', '444444')).rejects.toThrow(ServiceUnavailableException);
    });

    it('fails on non-JSON responses, HTTP errors and network failures', async () => {
      const provider = new Msg91SmsProvider(sendOtpConfig());
      jest.spyOn((provider as any).logger, 'error').mockImplementation();

      global.fetch = jest.fn().mockResolvedValue({ ok: true, status: 200, text: async () => '<html>' }) as any;
      await expect(provider.sendOtp('9876543210', '555555')).rejects.toThrow(ServiceUnavailableException);

      global.fetch = jest.fn().mockResolvedValue({ ok: false, status: 500, text: async () => '' }) as any;
      await expect(provider.sendOtp('9876543210', '555555')).rejects.toThrow(ServiceUnavailableException);

      global.fetch = jest.fn().mockRejectedValue(new Error('ETIMEDOUT')) as any;
      await expect(provider.sendOtp('9876543210', '555555')).rejects.toThrow(ServiceUnavailableException);
    });

    it('rejects a non-Indian mobile number without calling fetch', async () => {
      const fetchMock = jest.fn();
      global.fetch = fetchMock as any;

      await expect(new Msg91SmsProvider(sendOtpConfig()).sendOtp('12345', '666666')).rejects.toThrow(
        ServiceUnavailableException,
      );
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });
});
