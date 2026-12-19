import { IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from 'class-validator';

export class GroceryProductQueryDto {
  @IsOptional()
  @IsUUID(undefined, { message: 'category must be a valid category id' })
  category?: string;

  @IsOptional()
  @IsString()
  @MaxLength(60, { message: 'Search is limited to 60 characters.' })
  q?: string;
}

export class GroceryCartQueryDto {
  /** Saved delivery address that sets the delivery fee. Without it the fee is null. */
  @IsOptional()
  @IsUUID(undefined, { message: 'addressId must be a valid UUID' })
  addressId?: string;
}

export class SetGroceryCartItemDto {
  /** Exact quantity wanted, not an increment. 0 removes the product. */
  @IsInt({ message: 'quantity must be a whole number' })
  @Min(0, { message: 'quantity cannot be negative' })
  @Max(50, { message: 'quantity cannot exceed 50 per item' })
  quantity!: number;
}
