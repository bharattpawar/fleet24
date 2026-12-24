import { Body, Controller, Get, Post, Query, UseGuards } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf } from 'class-validator';
import { AuthenticatedUserPayload, CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminNotificationsService } from './admin-notifications.service';

export const AUDIENCES = ['customers', 'riders', 'restaurants'] as const;
export const KINDS = ['offer', 'update'] as const;
export const LINKS = ['home', 'grocery', 'orders', 'outlet'] as const;

const Trimmed = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

export class AudienceQueryDto {
  @IsIn(AUDIENCES) audience!: (typeof AUDIENCES)[number];
  @IsIn(KINDS) kind!: (typeof KINDS)[number];
  /** Send to this one person instead of everyone. */
  @IsOptional() @IsString() @MaxLength(20) phone?: string;
}

export class SendNotificationDto extends AudienceQueryDto {
  /** Made by the browser when the form opens; sending the same id twice sends once. */
  @IsUUID() id!: string;
  @Trimmed() @IsString() @IsNotEmpty() @MaxLength(65) title!: string;
  @Trimmed() @IsString() @IsNotEmpty() @MaxLength(240) body!: string;
  @IsIn(LINKS) link!: (typeof LINKS)[number];
  @ValidateIf((dto: SendNotificationDto) => dto.link === 'outlet') @IsUUID() outletId?: string;
}

export class NotificationHistoryQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
}

@Controller('admin/notifications')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminNotificationsController {
  constructor(private readonly notifications: AdminNotificationsService) {}

  @Get()
  history(@Query() query: NotificationHistoryQueryDto) {
    return this.notifications.history(query.page ?? 1);
  }

  /** Restaurants and shops a message can open. */
  @Get('outlets')
  outlets() {
    return this.notifications.outlets();
  }

  /** How many people and phones a message would reach. Sends nothing. */
  @Get('audience')
  audience(@Query() query: AudienceQueryDto) {
    return this.notifications.audience(query);
  }

  @Post()
  send(@CurrentUser() user: AuthenticatedUserPayload, @Body() dto: SendNotificationDto) {
    return this.notifications.send(user.userId, dto);
  }
}
