import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { AuthService } from './auth.service';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import { SMS_PROVIDER_TOKEN } from './sms/sms-provider.interface';

describe('AuthService (Unit Tests)', () => {
  let service: AuthService;
  let mockDb: any;
  let mockSmsProvider: any;
  let mockJwtService: any;
  let mockConfigService: any;

  beforeEach(async () => {
    mockDb = {
      query: {
        phoneOtpChallenges: {
          findFirst: jest.fn(),
        },
        users: {
          findFirst: jest.fn(),
        },
        userSessions: {
          findFirst: jest.fn(),
        },
      },
      insert: jest.fn().mockReturnValue({
        values: jest.fn().mockReturnValue({
          returning: jest.fn(),
        }),
      }),
      update: jest.fn().mockReturnValue({
        set: jest.fn().mockReturnValue({
          // Awaitable for plain updates, with .returning() for conditional ones (attempt
          // reservation and claiming the OTP): by default the row was updated.
          where: jest.fn().mockImplementation(() =>
            Object.assign(Promise.resolve(undefined), {
              returning: jest.fn().mockResolvedValue([{ id: 'challenge-id-1', attemptsCount: 1, maxAttempts: 5 }]),
            }),
          ),
        }),
      }),
    };

    mockSmsProvider = {
      sendOtp: jest.fn().mockResolvedValue(true),
    };

    mockJwtService = {
      signAsync: jest.fn().mockResolvedValue('mock_access_jwt_token'),
      verifyAsync: jest.fn(),
    };

    mockConfigService = {
      get: jest.fn((key: string, defaultValue?: any) => {
        const configMap: Record<string, any> = {
          OTP_EXPIRY_SECONDS: 300,
          OTP_RESEND_COOLDOWN_SECONDS: 60,
          OTP_MAX_ATTEMPTS: 5,
          JWT_ACCESS_SECRET: 'test_secret_for_auth_spec',
          JWT_ACCESS_EXPIRY: '15m',
          JWT_REFRESH_EXPIRY_DAYS: 30,
        };
        return configMap[key] !== undefined ? configMap[key] : defaultValue;
      }),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: DRIZZLE_CONNECTION, useValue: mockDb },
        { provide: SMS_PROVIDER_TOKEN, useValue: mockSmsProvider },
        { provide: JwtService, useValue: mockJwtService },
        { provide: ConfigService, useValue: mockConfigService },
      ],
    }).compile();

    service = module.get<AuthService>(AuthService);
  });

  describe('normalizePhoneNumber', () => {
    it('uses the configured fixed OTP for development requests', async () => {
      mockConfigService.get.mockImplementation((key: string, fallback?: any) =>
        key === 'NODE_ENV' ? 'development' : key === 'DEV_FIXED_OTP' ? '123456' : fallback);
      expect(service.generateSecureOtp()).toBe('123456');
      await service.requestOtp('9876543210');
      expect(mockSmsProvider.sendOtp).toHaveBeenCalledWith('+919876543210', '123456');
      expect(mockDb.insert().values).toHaveBeenCalledWith(expect.objectContaining({ otpHash: service.hashValue('123456') }));
    });

    it('ignores DEV_FIXED_OTP and sends a real random OTP when a real SMS provider (msg91) is configured', async () => {
      mockConfigService.get.mockImplementation((key: string, fallback?: any) =>
        key === 'NODE_ENV'
          ? 'development'
          : key === 'DEV_FIXED_OTP'
            ? '123456'
            : key === 'ALLOW_DEV_AUTH_BYPASS'
              ? 'true'
              : key === 'SMS_PROVIDER'
                ? 'msg91'
                : fallback);
      const otps = new Set(Array.from({ length: 20 }, () => service.generateSecureOtp()));
      expect(otps.has('123456') && otps.size === 1).toBe(false);
      expect(otps.size).toBeGreaterThan(1);
      await service.requestOtp('9876543210');
      const sent = mockSmsProvider.sendOtp.mock.calls.at(-1)![1] as string;
      expect(sent).toMatch(/^[1-9]\d{5}$/);
      expect(mockDb.insert().values).toHaveBeenLastCalledWith(
        expect.objectContaining({ otpHash: service.hashValue(sent) }),
      );
    });

    it.each(['production', 'test'])('never reads the fixed OTP setting in %s', (env) => {
      mockConfigService.get.mockImplementation((key: string, fallback?: any) =>
        key === 'NODE_ENV' ? env : key === 'DEV_FIXED_OTP' ? '123456' : fallback);
      expect(service.generateSecureOtp()).toMatch(/^[1-9]\d{5}$/);
      expect(mockConfigService.get).not.toHaveBeenCalledWith('DEV_FIXED_OTP');
    });
    it('should format 10-digit Indian numbers with +91', () => {
      expect(service.normalizePhoneNumber('9876543210')).toBe('+919876543210');
      expect(service.normalizePhoneNumber('09876543210')).toBe('+919876543210');
      expect(service.normalizePhoneNumber('+919876543210')).toBe('+919876543210');
      expect(service.normalizePhoneNumber('919876543210')).toBe('+919876543210');
    });
  });

  it.each(['test', 'production'])('rejects test phone numbers in %s even with the dev flag', async (env) => {
    mockConfigService.get.mockImplementation((key: string) =>
      key === 'NODE_ENV' ? env : key === 'ALLOW_DEV_AUTH_BYPASS' ? 'true' : undefined,
    );

    await expect(service.requestOtp('1234567890')).rejects.toThrow('valid Indian mobile');
    await expect(service.verifyOtp('+911234567890', '123456')).rejects.toThrow('valid Indian mobile');
    expect(mockDb.query.phoneOtpChallenges.findFirst).not.toHaveBeenCalled();
  });

  it('permits the known test phone only when development opts in', async () => {
    mockConfigService.get.mockImplementation((key: string, fallback: unknown) =>
      key === 'NODE_ENV' ? 'development' : key === 'ALLOW_DEV_AUTH_BYPASS' ? 'true' : fallback,
    );
    await expect(service.requestOtp('1234567890')).resolves.toMatchObject({ cooldownSeconds: 60 });
    await expect(service.verifyOtp('1234567890', '123456')).rejects.toThrow('No OTP request found');
  });

  describe('requestOtp', () => {
    it('should generate, hash and dispatch OTP for a valid phone number', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce(null);

      const res = await service.requestOtp('+919876543210');

      expect(res.message).toBe('OTP sent successfully');
      expect(mockDb.insert).toHaveBeenCalled();
      expect(mockSmsProvider.sendOtp).toHaveBeenCalledWith(
        '+919876543210',
        expect.stringMatching(/^\d{6}$/),
      );
    });

    it('should enforce OTP resend cooldown', async () => {
      const recentDate = new Date(); // 0 seconds ago (< 60s cooldown)
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        createdAt: recentDate,
        isUsed: false,
      });

      await expect(service.requestOtp('+919876543210')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('does not save OTP challenge or trigger cooldown when SMS dispatch fails', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce(null);
      mockSmsProvider.sendOtp.mockResolvedValueOnce(false);

      await expect(service.requestOtp('+91 98765 43210')).rejects.toThrow(
        'Unable to send verification code right now',
      );
      expect(mockSmsProvider.sendOtp).toHaveBeenCalledWith(
        '+919876543210',
        expect.stringMatching(/^\d{6}$/),
      );
      expect(mockDb.insert).not.toHaveBeenCalled();
    });
  });

  describe('verifyOtp', () => {
    it('should reject verification if no challenge exists', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce(null);

      await expect(service.verifyOtp('+919876543210', '123456')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should reject already used OTP', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        isUsed: true,
        expiresAt: new Date(Date.now() + 100000),
      });

      await expect(service.verifyOtp('+919876543210', '123456')).rejects.toThrow(
        'This OTP has already been used.',
      );
    });

    it('should reject expired OTP', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        isUsed: false,
        expiresAt: new Date(Date.now() - 10000), // Expired
      });

      await expect(service.verifyOtp('+919876543210', '123456')).rejects.toThrow(
        'The OTP has expired.',
      );
    });

    it('should reject when maximum attempts exceeded', async () => {
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        isUsed: false,
        expiresAt: new Date(Date.now() + 100000),
        attemptsCount: 5,
        maxAttempts: 5,
      });

      await expect(service.verifyOtp('+919876543210', '123456')).rejects.toThrow(
        'Maximum verification attempts exceeded.',
      );
    });

    it('should increment attemptsCount on incorrect OTP', async () => {
      const plainOtp = '987654';
      const actualHash = service.hashValue('654321'); // Mismatched and not a dev bypass OTP

      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'challenge-id-1',
        isUsed: false,
        expiresAt: new Date(Date.now() + 100000),
        attemptsCount: 1,
        maxAttempts: 5,
        otpHash: actualHash,
      });

      await expect(service.verifyOtp('+919876543210', plainOtp)).rejects.toThrow(
        /Invalid OTP/,
      );
      expect(mockDb.update).toHaveBeenCalled();
    });

    it('refuses to compare once the database hands out no attempt slot (limit reached by parallel requests)', async () => {
      const otp = '654321';
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'challenge-id-1',
        isUsed: false,
        expiresAt: new Date(Date.now() + 100000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: service.hashValue(otp),
      });
      mockDb.update.mockReturnValueOnce({
        set: jest.fn().mockReturnValue({
          where: jest.fn().mockReturnValue({ returning: jest.fn().mockResolvedValue([]) }),
        }),
      });

      // Even the correct code is refused: the slots were used up by other requests.
      await expect(service.verifyOtp('+919876543210', otp)).rejects.toThrow('Maximum verification attempts exceeded.');
      expect(mockDb.query.users.findFirst).not.toHaveBeenCalled();
    });

    it('should successfully verify OTP, create user session and issue tokens', async () => {
      const plainOtp = '123456';
      const actualHash = service.hashValue(plainOtp);

      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'challenge-id-1',
        isUsed: false,
        expiresAt: new Date(Date.now() + 100000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: actualHash,
      });

      // Mock user exists
      mockDb.query.users.findFirst.mockResolvedValueOnce({
        id: 'user-uuid-1',
        phone: '+919876543210',
        fullName: 'Test Customer',
        email: 'test@example.com',
        isActive: true,
        roles: [{ role: 'customer' }],
      });

      // Mock session insert returning
      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([
            { id: 'session-uuid-1' },
          ]),
        }),
      });

      const result = await service.verifyOtp('+919876543210', plainOtp);

      expect(result.tokens.accessToken).toBe('mock_access_jwt_token');
      expect(result.tokens.refreshToken).toMatch(/^session-uuid-1\./);
      expect(result.user.roles).toContain('customer');
    });
  });

  describe('refreshTokens', () => {
    it('should reject refresh token with invalid structure', async () => {
      await expect(service.refreshTokens('invalid-structure')).rejects.toThrow(
        UnauthorizedException,
      );
    });

    it('should detect reuse of a revoked session', async () => {
      mockDb.query.userSessions.findFirst.mockResolvedValueOnce({
        id: 'session-id',
        isRevoked: true,
      });

      await expect(service.refreshTokens('session-id.secret')).rejects.toThrow(
        'Session has been revoked.',
      );
    });

    it('should rotate valid refresh token and revoke previous session', async () => {
      const rawToken = 'plain-refresh-token';
      const hash = service.hashValue(rawToken);

      mockDb.query.userSessions.findFirst.mockResolvedValueOnce({
        id: 'session-id-1',
        userId: 'user-id-1',
        refreshTokenHash: hash,
        isRevoked: false,
        expiresAt: new Date(Date.now() + 1000000),
      });

      mockDb.query.users.findFirst.mockResolvedValueOnce({
        id: 'user-id-1',
        phone: '+919876543210',
        isActive: true,
        roles: [{ role: 'customer' }],
      });

      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([
            { id: 'session-id-2' },
          ]),
        }),
      });

      const res = await service.refreshTokens(`session-id-1.${rawToken}`);

      expect(res.accessToken).toBe('mock_access_jwt_token');
      expect(mockDb.update).toHaveBeenCalled(); // Revoked old session
    });
  });

  describe('logout', () => {
    it('should mark user session as revoked', async () => {
      const res = await service.logout('session-id-1');
      expect(res.message).toBe('Logged out successfully');
      expect(mockDb.update).toHaveBeenCalled();
    });
  });
  describe('authentication hardening', () => {
    const baseConfig: Record<string, any> = {
      OTP_EXPIRY_SECONDS: 300,
      OTP_RESEND_COOLDOWN_SECONDS: 60,
      OTP_MAX_ATTEMPTS: 5,
      JWT_ACCESS_SECRET: 'test_secret_for_auth_spec',
      JWT_ACCESS_EXPIRY: '15m',
      JWT_REFRESH_EXPIRY_DAYS: 30,
    };
    const useConfig = (extra: Record<string, any>) => {
      const map = { ...baseConfig, ...extra };
      mockConfigService.get.mockImplementation((key: string, defaultValue?: any) =>
        map[key] !== undefined ? map[key] : defaultValue,
      );
    };
    const pendingChallenge = () => ({
      id: 'challenge-id-1',
      isUsed: false,
      expiresAt: new Date(Date.now() + 100000),
      attemptsCount: 0,
      maxAttempts: 5,
      otpHash: service.hashValue('654321'),
    });

    it.each([
      ['NODE_ENV unset', {}],
      ['production', { NODE_ENV: 'production', ALLOW_DEV_AUTH_BYPASS: 'true' }],
      ['development without opt-in', { NODE_ENV: 'development' }],
    ])('rejects the dev OTP 123456 when %s', async (_label, extra) => {
      useConfig(extra);
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce(pendingChallenge());
      await expect(service.verifyOtp('+919876543210', '123456')).rejects.toThrow(/Invalid OTP/);
    });

    describe('master OTP bypass with the real MSG91 provider', () => {
      const challenge = () => ({
        id: 'challenge-id-1',
        isUsed: false,
        expiresAt: new Date(Date.now() + 100000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: service.hashValue('654321'),
      });
      const verify = (otp: string) =>
        (service as any).verifyChallengeAttempt(challenge(), service.hashValue(otp), otp);

      it.each(['123456', '000000'])(
        'still accepts %s in explicit local development, so real MSG91 testing and the bypass coexist',
        async (otp) => {
          useConfig({ NODE_ENV: 'development', ALLOW_DEV_AUTH_BYPASS: 'true', SMS_PROVIDER: 'msg91' });
          await expect(verify(otp)).resolves.toBeDefined();
        },
      );

      it('accepts the real delivered code with the bypass off (real-only testing)', async () => {
        useConfig({ NODE_ENV: 'development', SMS_PROVIDER: 'msg91' });
        await expect(verify('654321')).resolves.toBeDefined();
      });

      it.each([
        ['development without opt-in', { NODE_ENV: 'development' }],
        ['production', { NODE_ENV: 'production', ALLOW_DEV_AUTH_BYPASS: 'true' }],
        ['test', { NODE_ENV: 'test', ALLOW_DEV_AUTH_BYPASS: 'true' }],
        ['NODE_ENV unset', { ALLOW_DEV_AUTH_BYPASS: 'true' }],
      ])('rejects the master OTP when %s', async (_label, extra) => {
        useConfig({ SMS_PROVIDER: 'msg91', ...extra });
        await expect(verify('123456')).rejects.toThrow(/Invalid OTP/);
        await expect(verify('000000')).rejects.toThrow(/Invalid OTP/);
      });
    });

    it('verifies Google tokens only against configured client IDs, with no fallback', async () => {
      useConfig({ GOOGLE_CLIENT_IDS: 'web-id.apps.googleusercontent.com, android-id.apps.googleusercontent.com' });
      const verifyIdToken = jest.fn().mockRejectedValue(new Error('Wrong recipient, payload audience != requiredAudience'));
      (service as any).googleClient = { verifyIdToken };
      const header = Buffer.from(JSON.stringify({ alg: 'RS256' })).toString('base64');
      const body = Buffer.from(JSON.stringify({ aud: 'some-other-app.apps.googleusercontent.com' })).toString('base64');

      await expect(service.authenticateGoogleUser(`${header}.${body}.sig`)).rejects.toThrow(UnauthorizedException);
      expect(verifyIdToken).toHaveBeenCalledTimes(1);
      expect(verifyIdToken).toHaveBeenCalledWith({
        idToken: `${header}.${body}.sig`,
        audience: ['web-id.apps.googleusercontent.com', 'android-id.apps.googleusercontent.com'],
      });
    });

    it('rejects Google accounts whose email is not verified', async () => {
      useConfig({ GOOGLE_CLIENT_IDS: 'web-id.apps.googleusercontent.com' });
      (service as any).googleClient = {
        verifyIdToken: jest.fn().mockResolvedValue({
          getPayload: () => ({ sub: 'g-1', email: 'victim@example.com', email_verified: false }),
        }),
      };
      await expect(service.authenticateGoogleUser('a.b.c')).rejects.toThrow(/not verified/);
      expect(mockDb.query.users.findFirst).not.toHaveBeenCalled();
    });

    it('rejects Google sign-in when no client IDs are configured', async () => {
      useConfig({});
      const verifyIdToken = jest.fn();
      (service as any).googleClient = { verifyIdToken };
      await expect(service.authenticateGoogleUser('a.b.c')).rejects.toThrow(UnauthorizedException);
      expect(verifyIdToken).not.toHaveBeenCalled();
    });

    it('ignores the mock Google token unless the dev bypass is explicitly enabled', async () => {
      useConfig({ NODE_ENV: 'development' });
      await expect(service.authenticateGoogleUser('mock-google-id-token')).rejects.toThrow(UnauthorizedException);
    });
  });

  describe('Google-to-phone account linking', () => {
    const googleUserRecord = () => ({
      id: 'usr-google-1',
      phone: null,
      fullName: 'Google Customer',
      email: 'google.customer@example.com',
      googleId: 'g-sub-1',
      isActive: true,
      roles: [{ role: 'customer' }],
    });

    it('links verified phone to the same Google-authenticated user without creating or switching accounts', async () => {
      // 1. Google sign-in creates/returns user without a phone
      (service as any).googleClient = {
        verifyIdToken: jest.fn().mockResolvedValue({
          getPayload: () => ({
            sub: 'g-sub-1',
            email: 'google.customer@example.com',
            email_verified: true,
            name: 'Google Customer',
          }),
        }),
      };
      mockConfigService.get.mockImplementation((key: string, defaultValue?: any) => {
        const map: Record<string, any> = {
          GOOGLE_CLIENT_IDS: 'web-client.apps.googleusercontent.com',
          OTP_EXPIRY_SECONDS: 300,
          OTP_RESEND_COOLDOWN_SECONDS: 60,
          OTP_MAX_ATTEMPTS: 5,
          JWT_ACCESS_SECRET: 'test_secret_for_auth_spec',
          JWT_ACCESS_EXPIRY: '15m',
          JWT_REFRESH_EXPIRY_DAYS: 30,
        };
        return map[key] !== undefined ? map[key] : defaultValue;
      });

      mockDb.query.users.findFirst
        .mockResolvedValueOnce(null) // by googleId
        .mockResolvedValueOnce(null) // by email
        .mockResolvedValueOnce(googleUserRecord()); // reload created user
      mockDb.insert
        .mockReturnValueOnce({
          values: jest.fn().mockReturnValueOnce({
            returning: jest.fn().mockResolvedValueOnce([{ id: 'usr-google-1' }]),
          }),
        })
        .mockReturnValueOnce({ values: jest.fn() }) // userRoles insert
        .mockReturnValueOnce({
          values: jest.fn().mockReturnValueOnce({
            returning: jest.fn().mockResolvedValueOnce([{ id: 'sess-google-1' }]),
          }),
        });

      const googleAuth = await service.authenticateGoogleUser('valid-google-id-token');
      expect(googleAuth.needsPhoneVerification).toBe(true);
      expect(googleAuth.user.id).toBe('usr-google-1');
      expect(googleAuth.user.phone).toBeNull();

      // 2. Request phone link OTP
      mockDb.query.users.findFirst
        .mockResolvedValueOnce(googleUserRecord()) // current user
        .mockResolvedValueOnce(null); // no user owns +919876543210
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce(null);
      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([{ id: 'link-challenge-1' }]),
        }),
      });
      mockJwtService.signAsync.mockResolvedValueOnce('signed-link-token-1');

      const linkRequest = await service.requestPhoneLinkOtp('usr-google-1', '9876543210');
      expect(linkRequest.linkToken).toBe('signed-link-token-1');
      expect(mockSmsProvider.sendOtp).toHaveBeenCalledTimes(1);
      const sentOtp = mockSmsProvider.sendOtp.mock.calls[0][1];

      // Challenge hash is user+phone-bound, so anonymous verifyOtp must reject it
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'link-challenge-1',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: (service as any).phoneLinkOtpHash('usr-google-1', '+919876543210', sentOtp),
      });
      await expect(service.verifyOtp('+919876543210', sentOtp)).rejects.toThrow(/Invalid OTP/);

      // 3. Verify link OTP attaches phone to the exact same usr-google-1 identity
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'link-challenge-1',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'link-challenge-1',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: (service as any).phoneLinkOtpHash('usr-google-1', '+919876543210', sentOtp),
      });
      mockDb.query.users.findFirst
        .mockResolvedValueOnce(googleUserRecord()) // current user still unlinked
        .mockResolvedValueOnce(null) // no conflicting owner
        .mockResolvedValueOnce({
          ...googleUserRecord(),
          phone: '+919876543210',
        }); // reloaded linked user
      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([{ id: 'sess-google-2' }]),
        }),
      });

      const linked = await service.verifyPhoneLinkOtp(
        'usr-google-1',
        'sess-google-1',
        '9876543210',
        sentOtp,
        'signed-link-token-1',
      );

      expect(linked.user.id).toBe(googleAuth.user.id);
      expect(linked.user.email).toBe('google.customer@example.com');
      expect(linked.user.phone).toBe('+919876543210');
      expect(linked.tokens.refreshToken).toMatch(/^sess-google-2\./);
    });

    it('rejects link request with ConflictException before sending SMS when phone belongs to another user', async () => {
      mockDb.query.users.findFirst
        .mockResolvedValueOnce(googleUserRecord())
        .mockResolvedValueOnce({ id: 'usr-other-2', phone: '+919876543210' });

      await expect(service.requestPhoneLinkOtp('usr-google-1', '9876543210')).rejects.toThrow(
        ConflictException,
      );
      expect(mockSmsProvider.sendOtp).not.toHaveBeenCalled();
      expect(mockDb.insert).not.toHaveBeenCalled();
    });

    it('binds verification to authenticated user and intended phone', async () => {
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'link-challenge-1',
      });
      await expect(
        service.verifyPhoneLinkOtp('usr-attacker-2', 'sess-2', '9876543210', '654321', 'tok'),
      ).rejects.toThrow(ForbiddenException);

      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'link-challenge-1',
      });
      await expect(
        service.verifyPhoneLinkOtp('usr-google-1', 'sess-1', '9999999999', '654321', 'tok'),
      ).rejects.toThrow(/does not match/);
    });

    it('handles expired codes, incorrect retries within budget, and max attempts', async () => {
      // Expired
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'c-exp',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'c-exp',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() - 1000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: (service as any).phoneLinkOtpHash('usr-google-1', '+919876543210', '654321'),
      });
      await expect(
        service.verifyPhoneLinkOtp('usr-google-1', 's1', '9876543210', '654321', 'tok'),
      ).rejects.toThrow(/expired/);

      // Incorrect retry increments attempts, then valid retry succeeds
      const challengeHash = (service as any).phoneLinkOtpHash('usr-google-1', '+919876543210', '654321');
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'c-retry',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'c-retry',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: challengeHash,
      });
      await expect(
        service.verifyPhoneLinkOtp('usr-google-1', 's1', '9876543210', '111111', 'tok'),
      ).rejects.toThrow(/Attempts remaining: 4/);
      expect(mockDb.update).toHaveBeenCalled();

      // Valid retry with attemptsCount = 1 succeeds
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'c-retry',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'c-retry',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 1,
        maxAttempts: 5,
        otpHash: challengeHash,
      });
      mockDb.query.users.findFirst
        .mockResolvedValueOnce(googleUserRecord())
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce({ ...googleUserRecord(), phone: '+919876543210' });
      mockDb.insert.mockReturnValueOnce({
        values: jest.fn().mockReturnValueOnce({
          returning: jest.fn().mockResolvedValueOnce([{ id: 's2' }]),
        }),
      });
      const retried = await service.verifyPhoneLinkOtp(
        'usr-google-1',
        's1',
        '9876543210',
        '654321',
        'tok',
      );
      expect(retried.user.id).toBe('usr-google-1');
      expect(retried.user.phone).toBe('+919876543210');

      // Exhausted max attempts rejects
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'c-max',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'c-max',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 5,
        maxAttempts: 5,
        otpHash: challengeHash,
      });
      await expect(
        service.verifyPhoneLinkOtp('usr-google-1', 's1', '9876543210', '654321', 'tok'),
      ).rejects.toThrow(/Maximum verification attempts exceeded/);
    });

    it('rejects verify with ConflictException when phone was claimed by another account during OTP window', async () => {
      const challengeHash = (service as any).phoneLinkOtpHash('usr-google-1', '+919876543210', '654321');
      mockJwtService.verifyAsync.mockResolvedValueOnce({
        typ: 'phone_link',
        userId: 'usr-google-1',
        phone: '+919876543210',
        challengeId: 'c-race',
      });
      mockDb.query.phoneOtpChallenges.findFirst.mockResolvedValueOnce({
        id: 'c-race',
        phone: '+919876543210',
        isUsed: false,
        expiresAt: new Date(Date.now() + 60000),
        attemptsCount: 0,
        maxAttempts: 5,
        otpHash: challengeHash,
      });
      mockDb.query.users.findFirst
        .mockResolvedValueOnce(googleUserRecord())
        .mockResolvedValueOnce({ id: 'usr-other-2', phone: '+919876543210' });

      await expect(
        service.verifyPhoneLinkOtp('usr-google-1', 's1', '9876543210', '654321', 'tok'),
      ).rejects.toThrow(ConflictException);
    });
  });
});
