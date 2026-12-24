import type { MenuItemData } from '../components/MenuItemCard';
import { normalizeCategory } from './homeCategories';

export const ALL_ITEMS = 'all';
const OTHER_ITEMS = 'other';

export interface ShopCategory {
  id: string;
  title: string;
  /** A picture of something this shop really sells in the category. */
  photo: string | null;
}

const categoryId = (item: MenuItemData) => {
  const name = normalizeCategory(item.categoryName ?? '');
  return name ? `category:${name}` : OTHER_ITEMS;
};

/** "All", then the shop's own order; items without a category come last. One category is no choice, so then none. */
export function shopCategories(items: MenuItemData[]): ShopCategory[] {
  const found = new Map<string, ShopCategory>();
  for (const item of items) {
    const id = categoryId(item);
    const category = found.get(id);
    if (!category) found.set(id, { id, title: id === OTHER_ITEMS ? 'Other items' : item.categoryName!.trim(), photo: item.imageUrl });
    else category.photo ??= item.imageUrl;
  }
  if (found.size < 2) return [];
  const named = [...found.values()].filter(category => category.id !== OTHER_ITEMS);
  const other = found.get(OTHER_ITEMS);
  return [{ id: ALL_ITEMS, title: 'All', photo: null }, ...named, ...(other ? [other] : [])];
}

/** One category, or what a search finds in the whole shop. */
export function shopItems(items: MenuItemData[], { category = ALL_ITEMS, query = '' }: { category?: string; query?: string } = {}): MenuItemData[] {
  const term = query.trim().toLowerCase();
  return items.filter(item => (category === ALL_ITEMS || categoryId(item) === category)
    && (!term || [item.name, item.description, item.categoryName].some(text => text?.toLowerCase().includes(term))));
}
