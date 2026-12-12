import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

describe('AuthController phone linking', () => {
  let controller: AuthController;
  let mockAuthService: jest.Mocked<Pick<AuthService, 'requestPhoneLinkOtp' | 'verifyPhoneLinkOtp'>>;

  beforeEach(() => {
    mockAuthService = {
      requestPhoneLinkOtp: jest.fn(),
      verifyPhoneLinkOtp: jest.fn(),
    };
    controller = new AuthController(mockAuthService as unknown as AuthService);
  });

  it('guards phone link endpoints with JwtAuthGuard', () => {
    const requestGuards = Reflect.getMetadata(GUARDS_METADATA, AuthController.prototype.requestPhoneLinkOtp);
    const verifyGuards = Reflect.getMetadata(GUARDS_METADATA, AuthController.prototype.verifyPhoneLinkOtp);
    expect(requestGuards).toContain(JwtAuthGuard);
    expect(verifyGuards).toContain(JwtAuthGuard);
  });

  it('binds link request and verify calls strictly to the authenticated userId and sessionId', async () => {
    const user = {
      userId: 'usr-google-1',
      phone: '',
      sessionId: 'sess-google-1',
      roles: ['customer'],
    };

    mockAuthService.requestPhoneLinkOtp.mockResolvedValueOnce({
      message: 'OTP sent successfully',
      cooldownSeconds: 60,
      expiresInSeconds: 300,
      linkToken: 'link-tok-1',
    });

    await controller.requestPhoneLinkOtp(user, { phone: '9876543210' });
    expect(mockAuthService.requestPhoneLinkOtp).toHaveBeenCalledWith('usr-google-1', '9876543210');

    const req = {
      headers: { 'user-agent': 'Fleet24Test/1.0' },
      ip: '127.0.0.1',
      socket: { remoteAddress: '127.0.0.1' },
    } as any;

    mockAuthService.verifyPhoneLinkOtp.mockResolvedValueOnce({
      user: {
        id: 'usr-google-1',
        phone: '+919876543210',
        fullName: 'Google Customer',
        email: 'g@example.com',
        roles: ['customer'],
      },
      tokens: {
        accessToken: 'acc-2',
        refreshToken: 'ref-2',
      },
    });

    const result = await controller.verifyPhoneLinkOtp(
      user,
      { phone: '9876543210', otp: '654321', linkToken: 'link-tok-1' },
      req,
    );

    expect(mockAuthService.verifyPhoneLinkOtp).toHaveBeenCalledWith(
      'usr-google-1',
      'sess-google-1',
      '9876543210',
      '654321',
      'link-tok-1',
      'Fleet24Test/1.0',
      '127.0.0.1',
    );
    expect(result.user.id).toBe('usr-google-1');
    expect(result.user.phone).toBe('+919876543210');
  });
});
