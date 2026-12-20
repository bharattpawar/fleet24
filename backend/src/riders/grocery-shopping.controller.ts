import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { AuthenticatedUserPayload, CurrentUser, Roles } from '../auth/decorators/auth.decorators';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MEDIA_LIMITS } from '../media/image-info';
import { SaveGroceryPurchaseDto } from './dto/grocery-shopping.dto';
import { GroceryShoppingService } from './grocery-shopping.service';

/** Start shopping is POST riders/orders/:orderId/arrived; finish is POST riders/orders/:orderId/pickup. */
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
export class GroceryShoppingController {
  constructor(private readonly shopping: GroceryShoppingService) {}

  @Get('riders/orders/:orderId/grocery')
  @Roles('rider')
  getShopping(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.shopping.getShopping(user.userId, orderId);
  }

  @Get('riders/orders/:orderId/grocery/shops')
  @Roles('rider')
  listShops(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ) {
    return this.shopping.listShops(user.userId, orderId);
  }

  @Put('riders/orders/:orderId/grocery/purchases/:purchaseId')
  @Roles('rider')
  savePurchase(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @Param('purchaseId', ParseUUIDPipe) purchaseId: string,
    @Body() dto: SaveGroceryPurchaseDto,
  ) {
    return this.shopping.savePurchase(user.userId, orderId, purchaseId, dto);
  }

  /** Multipart, field "file". */
  @Post('riders/orders/:orderId/grocery/bill-photos')
  @Roles('rider')
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: MEDIA_LIMITS.maxBytes, files: 1 } }),
  )
  uploadBillPhoto(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('orderId', ParseUUIDPipe) orderId: string,
    @UploadedFile() file: { buffer: Buffer } | undefined,
  ) {
    return this.shopping.uploadBillPhoto(user.userId, orderId, file?.buffer);
  }

  @Get('grocery/bill-photos/:id')
  @Roles('rider', 'admin')
  async getBillPhoto(
    @CurrentUser() user: AuthenticatedUserPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const photo = await this.shopping.getBillPhoto(user, id);
    res.setHeader('Content-Type', photo.mimeType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.end(photo.data);
  }
}
