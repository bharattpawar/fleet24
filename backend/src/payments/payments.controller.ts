import {
  Controller,
  Post,
  Get,
  Param,
  Body,
  Req,
  Res,
  Headers,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { PaymentsService } from './payments.service';
import { RefundReconciliationService } from './refund-reconciliation.service';
import { DodoPaymentsService } from './dodo/dodo-payments.service';
import { CreatePaymentSessionDto } from './dto/payment.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles, CurrentUser, AuthenticatedUserPayload } from '../auth/decorators/auth.decorators';

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

@Controller()
export class PaymentsController {
  constructor(
    private readonly paymentsService: PaymentsService,
    private readonly reconciliationService: RefundReconciliationService,
    private readonly dodoPayments: DodoPaymentsService,
  ) {}

  /**
   * Admin Manual Reconciliation Endpoint
   * POST /api/v1/admin/refunds/reconcile-pending
   */
  @Post('admin/refunds/reconcile-pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async reconcilePendingRefunds(
    @Body('batchSize') batchSize?: number,
  ) {
    const limit = batchSize && batchSize > 0 && batchSize <= 100 ? batchSize : 25;
    return this.reconciliationService.reconcileBatch(limit);
  }

  /**
   * Admin: ask Dodo now about pending online payments (the job also does this every 2 minutes).
   * POST /api/v1/admin/payments/reconcile-pending
   */
  @Post('admin/payments/reconcile-pending')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @HttpCode(HttpStatus.OK)
  async reconcilePendingPayments(@Body('batchSize') batchSize?: number) {
    const limit = batchSize && batchSize > 0 && batchSize <= 100 ? batchSize : 25;
    return this.dodoPayments.reconcilePendingPayments(limit);
  }

  /**
   * 1. Create a Dodo checkout session for a pending order.
   * Also reachable as POST /api/v1/orders/:orderId/payment-session.
   * The response carries only the hosted checkout URL; no keys or secrets.
   */
  @Post('payments/orders/:orderId/session')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('customer')
  @HttpCode(HttpStatus.OK)
  async createSession(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
    @Body() dto: CreatePaymentSessionDto,
  ) {
    return this.dodoPayments.createSession(user.userId, orderId, dto?.returnUrl);
  }

  /**
   * 2. Payment status check. The app calls this after checkout closes. The server asks Dodo
   * directly; the order is only placed when Dodo confirms the payment.
   */
  @Post('payments/orders/:orderId/sync')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('customer')
  @HttpCode(HttpStatus.OK)
  async syncPayment(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', new ParseUUIDPipe()) orderId: string,
  ) {
    return this.dodoPayments.syncOrderPaymentForCustomer(user.userId, orderId);
  }

  /**
   * 3. Dodo Payments webhook (Standard Webhooks signature over the exact raw body).
   * Configure in the Dodo dashboard as <PUBLIC_API_BASE_URL>/api/v1/payments/dodo/webhook.
   */
  @Post('payments/dodo/webhook')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async handleDodoWebhook(@Req() req: Request) {
    const raw: Buffer | undefined = (req as any).rawBody;
    if (!raw) throw new BadRequestException('Raw request body is required for webhook verification.');
    return this.dodoPayments.handleWebhook(raw.toString('utf8'), req.headers as any);
  }

  /**
   * 4. Where Dodo sends the customer after checkout. Public. It asks Dodo for the payment status
   * server-side, then sends the customer back to the allowlisted app URL with orderId and status.
   * The status in that URL is a hint for the screen only; the app confirms with /sync.
   */
  @Get('payments/dodo/return')
  async dodoReturn(
    @Query('orderId') orderId: string | undefined,
    @Query('returnUrl') returnUrl: string | undefined,
    @Res() res: Response,
  ) {
    const target = this.dodoPayments.resolveAppReturnUrl(returnUrl);
    let status = 'pending';
    if (orderId && UUID_PATTERN.test(orderId)) {
      try {
        const state = await this.dodoPayments.syncFromReturnPage(orderId);
        if (state) status = state.outcome;
      } catch {
        status = 'pending';
      }
    }
    const params = new URLSearchParams({ status });
    if (orderId && UUID_PATTERN.test(orderId)) params.set('orderId', orderId);
    const separator = target.includes('?') ? '&' : '?';
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Referrer-Policy', 'no-referrer');
    return res.redirect(303, `${target}${separator}${params.toString()}`);
  }

  /**
   * 5. Legacy Razorpay webhook, kept so payments and refunds started on Razorpay before the
   * switch to Dodo can still complete. New payments never use it.
   */
  @Post('payments/webhook')
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  async handleWebhook(
    @Req() req: Request,
    @Headers('x-razorpay-signature') signature: string,
    @Headers('x-razorpay-event-id') eventId?: string,
  ) {
    if (!signature) {
      throw new BadRequestException('Missing x-razorpay-signature header.');
    }

    // Access raw body captured by NestFactory.create({ rawBody: true })
    const rawBody =
      (req as any).rawBody ||
      (req.body && Object.keys(req.body).length > 0 ? Buffer.from(JSON.stringify(req.body)) : null);
    if (!rawBody || (Buffer.isBuffer(rawBody) && rawBody.length === 0)) {
      throw new BadRequestException('Missing raw webhook request body.');
    }
    return this.paymentsService.handleWebhook(rawBody, signature, eventId);
  }
}
