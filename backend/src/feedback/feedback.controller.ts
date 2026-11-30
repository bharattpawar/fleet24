import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AuthenticatedUserPayload, CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminFeedbackQueryDto, ResolveFeedbackDto, SubmitFeedbackDto } from './feedback.dto';
import { FeedbackService } from './feedback.service';

/** Customer: rate a delivered order (and optionally report a problem). */
@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('customer')
export class CustomerFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  /** POST /api/v1/orders/:orderId/feedback */
  @Post(':orderId/feedback')
  submit(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: SubmitFeedbackDto,
  ) {
    return this.feedback.submit(user.userId, orderId, dto);
  }

  /** GET /api/v1/orders/:orderId/feedback -> { feedback: ... | null } */
  @Get(':orderId/feedback')
  get(@CurrentUser() user: AuthenticatedUserPayload, @Param('orderId', ParseUUIDPipe) orderId: string) {
    return this.feedback.getForCustomer(user.userId, orderId);
  }
}

/** Admin: ratings, complaints and quality ranking. */
@Controller('admin/feedback')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class AdminFeedbackController {
  constructor(private readonly feedback: FeedbackService) {}

  @Get()
  list(@Query() query: AdminFeedbackQueryDto) {
    return this.feedback.adminList(query);
  }

  @Get('summary')
  summary() {
    return this.feedback.adminSummary();
  }

  @Patch(':orderId/resolve')
  resolve(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Body() dto: ResolveFeedbackDto,
  ) {
    return this.feedback.resolve(user.userId, orderId, dto);
  }
}
