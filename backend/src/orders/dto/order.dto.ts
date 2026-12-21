import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsInt,
  Min,
  Max,
  IsUUID,
} from 'class-validator';
import { Type } from 'class-transformer';
import { IsVertical } from '../../common/vertical';
import type { Vertical } from '../../database/schema/enums';

export class AddCartItemDto {
  @IsUUID('4', { message: 'outletId must be a valid UUID' })
  @IsNotEmpty()
  outletId!: string;

  @IsUUID('4', { message: 'menuItemId must be a valid UUID' })
  @IsNotEmpty()
  menuItemId!: string;

  @Type(() => Number)
  @IsInt({ message: 'quantity must be a whole number' })
  @Min(1, { message: 'quantity must be at least 1' })
  @Max(50, { message: 'quantity cannot exceed 50 per item' })
  quantity!: number;

  /**
   * Client-chosen id of this add. Re-sending the same id with the same body never adds twice.
   * Optional so older app builds keep working (without that protection).
   */
  @IsOptional()
  @IsUUID('4', { message: 'mutationId must be a valid UUID' })
  mutationId?: string;
}

export class UpdateCartItemDto {
  @Type(() => Number)
  @IsInt({ message: 'quantity must be a whole number' })
  @Min(1, { message: 'quantity must be at least 1' })
  @Max(50, { message: 'quantity cannot exceed 50 per item' })
  quantity!: number;
}

export class CheckoutDto {
  @IsUUID('4', { message: 'deliveryAddressId must be a valid UUID' })
  @IsNotEmpty()
  deliveryAddressId!: string;

  @IsOptional()
  @IsString()
  customerInstructions?: string;

  @IsOptional()
  @IsString()
  idempotencyKey?: string;

  /** Section whose cart is checked out; food when left out. */
  @IsVertical()
  vertical?: Vertical;
}

export class CancelOrderDto {
  @IsOptional()
  @IsString()
  reason?: string;
}

export class OrderPaginationDto {
  /** Section to list; food when left out. */
  @IsVertical()
  vertical?: Vertical;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  page: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  @Min(1)
  @Max(50)
  limit: number = 20;
}
