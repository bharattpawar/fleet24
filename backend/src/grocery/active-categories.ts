import { asc } from 'drizzle-orm';
import * as schema from '../database/schema';

type CategoryRow = typeof schema.productCategories.$inferSelect;

/**
 * Categories customers can see, in display order: active, with every ancestor active too.
 * The tree is small, so it is read once and walked here.
 */
export async function loadActiveCategories(client: any): Promise<CategoryRow[]> {
  const rows: CategoryRow[] = await client.query.productCategories.findMany({
    orderBy: [asc(schema.productCategories.sortOrder), asc(schema.productCategories.name)],
  });
  const byId = new Map(rows.map((row) => [row.id, row]));
  const isVisible = (row: CategoryRow) => {
    const seen = new Set<string>();
    for (let node: CategoryRow | undefined = row; node; node = byId.get(node.parentId ?? '')) {
      if (!node.isActive || seen.has(node.id)) return false;
      seen.add(node.id);
    }
    return true;
  };
  return rows.filter(isVisible);
}

/** The category itself plus everything below it. */
export function categoryWithDescendants(categories: CategoryRow[], rootId: string): string[] {
  if (!categories.some((category) => category.id === rootId)) return [];
  const ids = [rootId];
  for (let i = 0; i < ids.length; i++) {
    ids.push(
      ...categories
        .filter((category) => category.parentId === ids[i])
        .map((category) => category.id),
    );
  }
  return ids;
}
