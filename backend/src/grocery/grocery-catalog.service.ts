import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, eq, ilike, inArray, or } from 'drizzle-orm';
import { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { DRIZZLE_CONNECTION } from '../database/database.constants';
import * as schema from '../database/schema';
import { categoryWithDescendants, loadActiveCategories } from './active-categories';
import { GroceryProductView, toProductView } from './grocery-product.mapper';

/** The product list is not paged, so it is capped here. */
export const MAX_PRODUCTS = 200;
const PRODUCTS_PER_HOME_SECTION = 10;

/** Public grocery catalogue. Only active products in active categories are ever returned. */
@Injectable()
export class GroceryCatalogService {
  constructor(
    @Inject(DRIZZLE_CONNECTION)
    private readonly db: NodePgDatabase<typeof schema>,
  ) {}

  /** Top-level categories. Filtering products by one also returns its subcategories' products. */
  async listCategories() {
    const categories = await loadActiveCategories(this.db);
    return categories
      .filter((category) => !category.parentId)
      .map(({ id, name, imageUrl }) => ({ id, name, imageUrl }));
  }

  /** One section per top-level category that has products. */
  async getHome() {
    const all = await loadActiveCategories(this.db);
    const topLevel = all.filter((category) => !category.parentId);
    const sections = await Promise.all(
      topLevel.map(async ({ id, name }) => ({
        id,
        title: name,
        products: await this.findProducts(
          categoryWithDescendants(all, id),
          undefined,
          PRODUCTS_PER_HOME_SECTION,
        ),
      })),
    );
    return {
      categories: topLevel.map(({ id, name, imageUrl }) => ({ id, name, imageUrl })),
      sections: sections.filter((section) => section.products.length > 0),
    };
  }

  async listProducts(query: { category?: string; q?: string }): Promise<GroceryProductView[]> {
    const all = await loadActiveCategories(this.db);
    const categoryIds = query.category
      ? categoryWithDescendants(all, query.category)
      : all.map((category) => category.id);
    return this.findProducts(categoryIds, query.q?.trim(), MAX_PRODUCTS);
  }

  async getProduct(id: string): Promise<GroceryProductView> {
    const categoryIds = (await loadActiveCategories(this.db)).map((category) => category.id);
    const product = await this.db.query.products.findFirst({
      where: and(eq(schema.products.id, id), eq(schema.products.isActive, true)),
    });
    if (!product || !categoryIds.includes(product.categoryId)) {
      throw new NotFoundException('Product not found.');
    }
    return toProductView(product);
  }

  private async findProducts(categoryIds: string[], search: string | undefined, limit: number) {
    if (categoryIds.length === 0) return [];
    // Escape LIKE wildcards so "50%" searches for the text, not for everything.
    const pattern = search ? `%${search.replace(/[\\%_]/g, '\\$&')}%` : null;
    const rows = await this.db.query.products.findMany({
      where: and(
        eq(schema.products.isActive, true),
        inArray(schema.products.categoryId, categoryIds),
        pattern
          ? or(ilike(schema.products.name, pattern), ilike(schema.products.brand, pattern))
          : undefined,
      ),
      orderBy: [asc(schema.products.name), asc(schema.products.id)],
      limit,
    });
    return rows.map(toProductView);
  }
}
