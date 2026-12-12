import {
  Controller,
  Post,
  Get,
  Body,
  UseGuards,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request } from 'express';
import { AuthService } from './auth.service';
import { RequestOtpDto, VerifyOtpDto, VerifyPhoneLinkDto, RefreshTokenDto, GoogleAuthDto } from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { CurrentUser, AuthenticatedUserPayload } from './decorators/auth.decorators';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  /**
   * Google Sign-In / Sign-Up with verified Google ID token
   */
  @Post('google')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async googleAuth(@Body() dto: GoogleAuthDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.socket.remoteAddress;
    return this.authService.authenticateGoogleUser(dto.idToken, userAgent, ipAddress);
  }

  /**
   * Request OTP for login / sign up
   */
  @Post('otp/request')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async requestOtp(@Body() dto: RequestOtpDto) {
    return this.authService.requestOtp(dto.phone);
  }

  /**
   * Verify OTP and issue tokens
   */
  @Post('otp/verify')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async verifyOtp(@Body() dto: VerifyOtpDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.socket.remoteAddress;
    return this.authService.verifyOtp(dto.phone, dto.otp, userAgent, ipAddress);
  }

  /**
   * Request an OTP to verify and link a phone number to the signed-in account
   */
  @Post('phone/link/request')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async requestPhoneLinkOtp(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: RequestOtpDto,
  ) {
    return this.authService.requestPhoneLinkOtp(user.userId, dto.phone);
  }

  /**
   * Verify OTP and link the phone number to the signed-in account
   */
  @Post('phone/link/verify')
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async verifyPhoneLinkOtp(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: VerifyPhoneLinkDto,
    @Req() req: Request,
  ) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.socket.remoteAddress;
    return this.authService.verifyPhoneLinkOtp(
      user.userId,
      user.sessionId,
      dto.phone,
      dto.otp,
      dto.linkToken,
      userAgent,
      ipAddress,
    );
  }

  /**
   * Rotate refresh token and get fresh access token
   */
  @Post('refresh')
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async refreshTokens(@Body() dto: RefreshTokenDto, @Req() req: Request) {
    const userAgent = req.headers['user-agent'];
    const ipAddress = req.ip || req.socket.remoteAddress;
    return this.authService.refreshTokens(dto.refreshToken, userAgent, ipAddress);
  }

  /**
   * Revoke current session (Logout)
   */
  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.authService.logout(user.sessionId);
  }

  /**
   * Get current authenticated user's profile and roles
   */
  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.authService.getCurrentUserProfile(user.userId);
  }
}
