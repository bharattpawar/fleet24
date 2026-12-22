/**
 * Food and Grocery use the same shops, menu, cart and order APIs. This file is the only place that
 * says how a request asks for the Grocery section, and how a reply is recognised as grocery.
 */
export type Section = 'food' | 'grocery';

/** What the server calls a section. Older servers send nothing: those records are restaurants. */
export type ServerVertical = 'restaurant' | 'grocery';

export const sectionOf = (record: { vertical?: ServerVertical | null }): Section => (record.vertical === 'grocery' ? 'grocery' : 'food');

/** Food requests are left exactly as they are. */
export function withSection(path: string, section: Section): string {
  return section === 'grocery' ? `${path}${path.includes('?') ? '&' : '?'}vertical=grocery` : path;
}

/**
 * A server that does not know sections ignores the parameter and answers with restaurants. Those are
 * dropped, so Grocery is empty rather than wrong.
 */
export function onlySection<T extends { vertical?: ServerVertical | null }>(records: T[], section: Section): T[] {
  return section === 'grocery' ? records.filter(record => sectionOf(record) === 'grocery') : records;
}

/** Same rule for the cart: the food cart is never shown, changed or cleared as the grocery cart. */
export function cartForSection<T extends { vertical?: ServerVertical | null }>(cart: T | null, section: Section): T | null {
  return cart && section === 'grocery' && sectionOf(cart) !== 'grocery' ? null : cart;
}

/** Food and grocery orders in one list, newest first. */
export function mergeSections<T extends { createdAt: string }>(food: T[], grocery: T[]): T[] {
  if (!grocery.length) return food;
  return [...food, ...grocery].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
