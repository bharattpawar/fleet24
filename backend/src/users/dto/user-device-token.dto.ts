import { IsBoolean, IsIn, IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RegisterUserDeviceTokenDto {
  @IsNotEmpty()
  @IsString()
  token!: string;

  @IsIn(['customer', 'restaurant_staff'])
  appRole!: 'customer' | 'restaurant_staff';

  @IsOptional()
  @IsIn(['android', 'ios', 'web'])
  platform?: 'android' | 'ios' | 'web';
}

export class UnregisterUserDeviceTokenDto {
  @IsOptional()
  @IsString()
  token?: string;

  @IsOptional()
  @IsIn(['customer', 'restaurant_staff'])
  appRole?: 'customer' | 'restaurant_staff';
}

export class NotificationSettingsDto {
  @IsBoolean()
  offers!: boolean;
}
