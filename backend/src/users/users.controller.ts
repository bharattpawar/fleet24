import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  ParseUUIDPipe,
  UseGuards,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { UsersService } from './users.service';
import { UpdateProfileDto } from '../auth/dto/auth.dto';
import { CreateAddressDto, UpdateAddressDto } from './dto/address.dto';
import {
  NotificationSettingsDto,
  RegisterUserDeviceTokenDto,
  UnregisterUserDeviceTokenDto,
} from './dto/user-device-token.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CurrentUser, AuthenticatedUserPayload } from '../auth/decorators/auth.decorators';
import { NotificationService } from '../riders/notification.service';
import { AccountDeletionService } from './account-deletion.service';

@Controller('users')
@UseGuards(JwtAuthGuard)
export class UsersController {
  constructor(
    private readonly authService: AuthService,
    private readonly usersService: UsersService,
    @Optional()
    private readonly notificationService?: NotificationService,
    private readonly accountDeletion?: AccountDeletionService,
  ) {}

  @Delete('me')
  async deleteMe(@CurrentUser() user: AuthenticatedUserPayload) {
    if (!this.accountDeletion) throw new Error('Account deletion service is unavailable.');
    return this.accountDeletion.requestDeletion(user.userId);
  }

  /**
   * Update permitted profile fields for the authenticated user
   */
  @Patch('me')
  async updateMe(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: UpdateProfileDto,
  ) {
    return this.authService.updateProfile(user.userId, dto);
  }

  /** Whether this customer wants offers and news on their phone. Order updates are always sent. */
  @Get('me/notification-settings')
  async getNotificationSettings(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.usersService.getNotificationSettings(user.userId);
  }

  @Patch('me/notification-settings')
  async updateNotificationSettings(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: NotificationSettingsDto,
  ) {
    return this.usersService.updateNotificationSettings(user.userId, dto.offers);
  }

  /**
   * Get user saved delivery addresses
   */
  @Get('addresses')
  async getAddresses(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.usersService.getAddresses(user.userId);
  }

  /**
   * Create new delivery address
   */
  @Post('addresses')
  async createAddress(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: CreateAddressDto,
  ) {
    return this.usersService.createAddress(user.userId, dto);
  }

  /**
   * Update a saved address, e.g. to re-pin its location on the map.
   */
  @Patch('addresses/:addressId')
  async updateAddress(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('addressId', new ParseUUIDPipe()) addressId: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.usersService.updateAddress(user.userId, addressId, dto);
  }

  /**
   * Register or transfer an Expo push notification token for customer or restaurant staff accounts.
   */
  @Post('device-token')
  async registerDeviceToken(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: RegisterUserDeviceTokenDto,
  ) {
    const roles = Array.isArray(user.roles) ? user.roles : [];
    if (!roles.includes(dto.appRole) && !roles.includes('admin')) {
      throw new ForbiddenException(
        `Role '${dto.appRole}' is required to register device notifications for that app.`,
      );
    }

    return this.notificationService?.registerUserDeviceToken(
      user.userId,
      dto.appRole,
      dto.token,
      dto.platform ?? 'android',
    ) ?? { success: false, userId: user.userId, appRole: dto.appRole };
  }

  /**
   * Remove a user's Expo push token on logout (optionally scoped by appRole and device token).
   */
  @Delete('device-token')
  async unregisterDeviceToken(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query() query: UnregisterUserDeviceTokenDto,
  ) {
    return this.notificationService?.unregisterUserDeviceToken(user.userId, {
      appRole: query.appRole,
      token: query.token,
    }) ?? { success: true, removedCount: 0 };
  }
}
