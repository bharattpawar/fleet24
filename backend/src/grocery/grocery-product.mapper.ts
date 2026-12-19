import type * as schema from '../database/schema';

type ProductRow = typeof schema.products.$inferSelect;

export interface GroceryProductView {
  id: string;
  categoryId: string;
  name: string;
  unitLabel: string;
  price: number;
  imageUrl: string | null;
  description: string | null;
  isAvailable: boolean;
}

/** "500.000" + "g" -> "500 g". */
export function unitLabel(product: Pick<ProductRow, 'packSize' | 'packUnit'>): string {
  return `${Number(product.packSize)} ${product.packUnit}`;
}

export function toProductView(product: ProductRow): GroceryProductView {
  return {
    id: product.id,
    categoryId: product.categoryId,
    name: product.name,
    unitLabel: unitLabel(product),
    price: Number(product.sellingPrice),
    imageUrl: product.imageUrls[0] ?? null,
    description: product.description,
    isAvailable: product.isActive,
  };
}
