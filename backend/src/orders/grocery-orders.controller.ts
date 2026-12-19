import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { AuthenticatedUserPayload, CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { GroceryCartQueryDto, SetGroceryCartItemDto } from '../grocery/grocery.dto';
import { CheckoutDto } from './dto/order.dto';
import { GroceryCartService } from './grocery-cart.service';
import { OrdersService } from './orders.service';

@Controller('grocery')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('customer')
export class GroceryOrdersController {
  constructor(
    private readonly groceryCart: GroceryCartService,
    private readonly ordersService: OrdersService,
  ) {}

  /** GET /api/v1/grocery/cart?addressId=... */
  @Get('cart')
  getCart(@CurrentUser() user: AuthenticatedUserPayload, @Query() query: GroceryCartQueryDto) {
    return this.groceryCart.getCart(user.userId, query.addressId);
  }

  /** PUT /api/v1/grocery/cart/items/:productId?addressId=... { quantity } */
  @Put('cart/items/:productId')
  setItem(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('productId', new ParseUUIDPipe()) productId: string,
    @Body() dto: SetGroceryCartItemDto,
    @Query() query: GroceryCartQueryDto,
  ) {
    return this.groceryCart.setItem(user.userId, productId, dto.quantity, query.addressId);
  }

  @Delete('cart')
  clearCart(@CurrentUser() user: AuthenticatedUserPayload) {
    return this.groceryCart.clearCart(user.userId);
  }

  /** Places the grocery cart as an order. 503 while GROCERY_CHECKOUT_ENABLED is not 'true'. */
  @Post('orders')
  @HttpCode(HttpStatus.CREATED)
  checkout(@CurrentUser() user: AuthenticatedUserPayload, @Body() dto: CheckoutDto) {
    return this.ordersService.checkout(user.userId, dto, 'grocery');
  }
}
