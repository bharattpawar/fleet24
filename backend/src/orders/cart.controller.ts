import {
  Query,
  ParseUUIDPipe,
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  UseGuards,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { CartService } from './cart.service';
import { VerticalPipe } from '../common/vertical';
import type { Vertical } from '../database/schema/enums';
import { AddCartItemDto, UpdateCartItemDto } from './dto/order.dto';
import { ApplyPromoCodeDto } from '../promotions/dto/promotion.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles, CurrentUser, AuthenticatedUserPayload } from '../auth/decorators/auth.decorators';

@Controller('cart')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('customer')
export class CartController {
  constructor(private readonly cartService: CartService) {}

  /**
   * GET /api/v1/cart/delivery-estimate?addressId=...
   */
  @Get('delivery-estimate')
  async getDeliveryEstimate(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query('addressId', new ParseUUIDPipe()) addressId: string,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.getDeliveryEstimate(user.userId, addressId, vertical);
  }

  @Get()
  async getCart(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.getCart(user.userId, undefined, vertical);
  }

  /**
   * POST /api/v1/cart/mutations/:mutationId/resolve
   * Settles an add with an unknown outcome: 'applied', or 'cancelled' and it can never apply.
   */
  @Post('mutations/:mutationId/resolve')
  @HttpCode(HttpStatus.OK)
  async resolveMutation(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('mutationId', new ParseUUIDPipe()) mutationId: string,
  ) {
    return this.cartService.resolveMutation(user.userId, mutationId);
  }

  @Post('items')
  @HttpCode(HttpStatus.OK)
  async addItem(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: AddCartItemDto,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.addItem(user.userId, dto, vertical);
  }

  @Patch('items/:itemId')
  async updateItemQuantity(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateCartItemDto,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.updateItemQuantity(user.userId, itemId, dto, vertical);
  }

  @Delete('items/:itemId')
  async removeItem(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('itemId') itemId: string,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.removeItem(user.userId, itemId, vertical);
  }

  /** POST /api/v1/cart/promo { code } */
  @Post('promo')
  @HttpCode(HttpStatus.OK)
  async applyPromo(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Body() dto: ApplyPromoCodeDto,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.applyPromoCode(user.userId, dto.code, vertical);
  }

  @Delete('promo')
  async removePromo(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.removePromoCode(user.userId, vertical);
  }

  @Delete()
  async clearCart(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Query('vertical', VerticalPipe) vertical: Vertical,
  ) {
    return this.cartService.clearCart(user.userId, vertical);
  }
}
