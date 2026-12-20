import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsLatitude,
  IsLongitude,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value);

export class GroceryPurchaseLineDto {
  @IsUUID()
  orderItemId!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class SaveGroceryPurchaseDto {
  /** A shop from the list. Without it, send shopName (a shop Fleet24 does not know). */
  @IsOptional()
  @IsUUID()
  kiranaShopId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(150)
  shopName?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MaxLength(500)
  shopAddress?: string;

  @IsOptional()
  @IsLatitude()
  shopLatitude?: number;

  @IsOptional()
  @IsLongitude()
  shopLongitude?: number;

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GroceryPurchaseLineDto)
  itemsFound!: GroceryPurchaseLineDto[];

  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => GroceryPurchaseLineDto)
  itemsMissing!: GroceryPurchaseLineDto[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(1_000_000)
  billTotal?: number;

  @IsOptional()
  @IsUUID()
  billPhotoId?: string;

  @IsOptional()
  @Transform(trim)
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  upiReference?: string;
}
