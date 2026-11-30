import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { FEEDBACK_ISSUE_TYPES } from '../database/schema/feedback';

export class SubmitFeedbackDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  foodRating!: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  deliveryRating?: number;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  comment?: string;

  /** Set to report a problem with the order; the admin team then follows up. */
  @IsOptional()
  @IsIn(FEEDBACK_ISSUE_TYPES as unknown as string[])
  issueType?: string;
}

export class AdminFeedbackQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  /** 'open' | 'resolved' complaints only, 'any' complaint, or 'none' (ratings without a complaint). */
  @IsOptional()
  @IsIn(['open', 'resolved', 'any', 'none'])
  issue?: 'open' | 'resolved' | 'any' | 'none';

  /** Only ratings at or below this (food or delivery). */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  maxRating?: number;

  @IsOptional()
  @IsUUID()
  outletId?: string;

  @IsOptional()
  @IsUUID()
  riderId?: string;
}

export class ResolveFeedbackDto {
  @IsString()
  @MaxLength(1000)
  @ValidateIf((_, value) => value !== undefined)
  resolutionNote!: string;
}
