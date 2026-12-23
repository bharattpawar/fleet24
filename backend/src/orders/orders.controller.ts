import {
  Controller,
  ParseUUIDPipe,
  Get,
  Post,
  Param,
  Body,
  Query,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { OrdersService } from './orders.service';
import { PaymentsService } from '../payments/payments.service';
import { RiderOffersService } from '../riders/rider-offers.service';
import { DeliveryRouteService } from './delivery-route.service';
import { VerticalPipe } from '../common/vertical';
import type { Vertical } from '../database/schema/enums';
import { CheckoutDto, CancelOrderDto, OrderPaginationDto } from './dto/order.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles, CurrentUser, AuthenticatedUserPayload } from '../auth/decorators/auth.decorators';

@Controller('orders')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('customer')
export class OrdersController {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly paymentsService: PaymentsService,
    private readonly riderOffersService: RiderOffersService,
    private readonly deliveryRouteService: DeliveryRouteService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async checkout(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: CheckoutDto,
  ) {
    return this.ordersService.checkout(user.userId, dto);
  }

  /**
   * Alias: POST /api/v1/orders/:orderId/payment-session
   */
  @Post(':orderId/payment-session')
  @HttpCode(HttpStatus.OK)
  async createPaymentSession(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId') orderId: string,
  ) {
    return this.paymentsService.createPaymentSession(user.userId, orderId);
  }

  @Get()
  async listOrders(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query() query: OrderPaginationDto,
  ) {
    return this.ordersService.listCustomerOrders(user.userId, query);
  }

  /**
   * GET /api/v1/orders/active
   * Retrieves the customer's current active fulfillment order in one section (placed, confirmed, preparing, ready_for_pickup, out_for_delivery)
   */
  @Get('active')
  async getActiveOrder(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.ordersService.getActiveCustomerOrder(user.userId, vertical);
  }

  /**
   * GET /api/v1/orders/active/all
   * Every active fulfillment order of the customer across food and grocery (several allowed), newest first.
   */
  @Get('active/all')
  async getAllActiveOrders(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.ordersService.getActiveCustomerOrders(user.userId);
  }

  @Get(':orderId')
  async getOrderDetails(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId') orderId: string,
  ) {
    return this.ordersService.getCustomerOrderDetails(user.userId, orderId);
  }

  /**
   * GET /api/v1/orders/:orderId/delivery
   * Customer delivery status, assigned rider details, and whether delivery can be confirmed
   */
  @Get(':orderId/delivery')
  async getDeliveryDetails(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId') orderId: string,
  ) {
    return this.riderOffersService.getDeliveryForCustomer(user.userId, orderId);
  }

  /**
   * GET /api/v1/orders/:orderId/delivery/route
   * Road route and travel time to the customer, for the tracking map
   */
  @Get(':orderId/delivery/route')
  async getDeliveryRoute(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.deliveryRouteService.getForCustomer(user.userId, orderId);
  }

  /**
   * POST /api/v1/orders/:orderId/delivery/confirm
   * Customer taps "I got my order"; this completes the delivery.
   */
  @Post(':orderId/delivery/confirm')
  @HttpCode(HttpStatus.OK)
  async confirmDelivery(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.riderOffersService.confirmDeliveryByCustomer(user.userId, orderId);
  }

  @Post(':orderId/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelOrder(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId') orderId: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelOrder(user.userId, orderId, dto);
  }
}
