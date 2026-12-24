import type { MenuItemData } from '../components/MenuItemCard';

export interface MenuSection {
  title: string;
  items: MenuItemData[];
}

/** One row of the menu list: its sections are laid out one after another under the pinned tabs. */
export type MenuEntry =
  | { kind: 'tabs'; key: string }
  | { kind: 'section'; key: string; section: number; title: string; count: number }
  | { kind: 'dish'; key: string; section: number; item: MenuItemData };

const WHOLE_MENU = 'Menu';
const NO_CATEGORY = 'More dishes';

/**
 * Groups dishes under their categories, in the order the server first names them. Dishes without a
 * category come last. Search looks at the dish, its description and its category.
 */
export function menuSections(items: MenuItemData[], { query = '', vegOnly = false }: { query?: string; vegOnly?: boolean } = {}): MenuSection[] {
  const term = query.trim().toLowerCase();
  const groups = new Map<string, MenuSection>();
  const loose: MenuItemData[] = [];
  // Every category takes its place first, so a filter never changes the order.
  for (const item of items) {
    const title = item.categoryName?.trim();
    if (title && !groups.has(title.toLowerCase())) groups.set(title.toLowerCase(), { title, items: [] });
  }
  for (const item of items) {
    if (vegOnly && !item.isVeg) continue;
    if (term && ![item.name, item.description, item.categoryName].some(text => text?.toLowerCase().includes(term))) continue;
    const group = groups.get(item.categoryName?.trim().toLowerCase() ?? '');
    (group?.items ?? loose).push(item);
  }
  const sections = [...groups.values()].filter(section => section.items.length > 0);
  if (loose.length) sections.push({ title: groups.size ? NO_CATEGORY : WHOLE_MENU, items: loose });
  return sections;
}

/** The sections as rows of one list. The tabs are its first row, so that they can stay pinned. */
export function menuEntries(sections: MenuSection[], withTabs: boolean): MenuEntry[] {
  const entries: MenuEntry[] = withTabs ? [{ kind: 'tabs', key: 'tabs' }] : [];
  sections.forEach(({ title, items }, section) => {
    entries.push({ kind: 'section', key: `section:${title}`, section, title, count: items.length });
    for (const item of items) entries.push({ kind: 'dish', key: item.id, section, item });
  });
  return entries;
}
