import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Query, UseGuards } from '@nestjs/common';
import { IsEmail, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { Type } from 'class-transformer';
import { AuthenticatedUserPayload, CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminTeamService } from './admin-team.service';

export class GrantAdminDto {
  @IsOptional()
  @IsEmail()
  email?: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  phone?: string;
}

export class AuditLogQueryDto {
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) page?: number;
  @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100) limit?: number;
  @IsOptional() @IsString() @MaxLength(100) action?: string;
  @IsOptional() @IsString() @MaxLength(50) entityType?: string;
  @IsOptional() @IsString() @MaxLength(100) entityId?: string;
}

@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminTeamController {
  constructor(private readonly team: AdminTeamService) {}

  /** GET /api/v1/admin/team */
  @Get('team')
  list() {
    return this.team.listAdmins();
  }

  /** POST /api/v1/admin/team { email } or { phone } */
  @Post('team')
  grant(@CurrentUser() user: AuthenticatedUserPayload, @Body() dto: GrantAdminDto) {
    return this.team.grantAdmin(user.userId, dto);
  }

  /** DELETE /api/v1/admin/team/:userId */
  @Delete('team/:userId')
  revoke(@CurrentUser() user: AuthenticatedUserPayload, @Param('userId', ParseUUIDPipe) userId: string) {
    return this.team.revokeAdmin(user.userId, userId);
  }

  /** GET /api/v1/admin/audit-logs */
  @Get('audit-logs')
  auditLogs(@Query() query: AuditLogQueryDto) {
    return this.team.listAuditLogs(query);
  }
}
