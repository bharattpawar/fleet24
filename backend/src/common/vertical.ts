import { applyDecorators, BadRequestException, Injectable, PipeTransform } from '@nestjs/common';
import { IsIn, IsOptional } from 'class-validator';
import { Vertical, verticalEnum } from '../database/schema/enums';

/** Customer APIs without a section always mean food, so installed apps never see grocery. */
export const DEFAULT_VERTICAL: Vertical = 'restaurant';

const INVALID_VERTICAL = `vertical must be one of: ${verticalEnum.enumValues.join(', ')}`;

export function isGrocery(row: { vertical?: Vertical | null }): boolean {
  return row.vertical === 'grocery';
}

/** Optional `vertical` field of a DTO. */
export function IsVertical() {
  return applyDecorators(IsOptional(), IsIn(verticalEnum.enumValues, { message: INVALID_VERTICAL }));
}

/** `?vertical=` of a customer endpoint: missing means food, anything unknown is a 400. */
@Injectable()
export class VerticalPipe implements PipeTransform<unknown, Vertical> {
  transform(value: unknown): Vertical {
    if (value === undefined) return DEFAULT_VERTICAL;
    if (verticalEnum.enumValues.includes(value as Vertical)) return value as Vertical;
    throw new BadRequestException(INVALID_VERTICAL);
  }
}
