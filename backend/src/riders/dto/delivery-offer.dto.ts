import {
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

export class RejectDeliveryOfferDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
