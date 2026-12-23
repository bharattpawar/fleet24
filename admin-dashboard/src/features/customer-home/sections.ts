export type TargetType = 'category' | 'restaurant' | 'outlet' | 'dish';
export type Kind = 'shortcuts' | 'search_hints' | 'banner' | 'tiles' | 'rail' | 'category' | 'row';
export type RailFilter = 'all' | 'offers' | 'fast' | 'offers100' | 'fast10';
export type ShortcutAction = 'food' | 'offers' | 'fast' | 'veg' | 'favourites' | 'orders' | 'profile' | 'instant' | 'dineout' | 'scenes';
export type Shortcut = { title: string; image: string; alt?: string; badge?: string; action: ShortcutAction };
export type Target = { type: TargetType; id: string; title?: string; subtitle?: string; image?: string; alt?: string };
export type Section = {
  kind: Kind;
  title: string;
  image?: string;
  imageLeft?: string;
  imageAlt?: string;
  cta?: string;
  eyebrow?: string;
  subtitle?: string;
  hidden?: boolean;
  tabs?: { label: string; filter: RailFilter }[];
  hints?: string[];
  shortcuts?: Shortcut[];
  targets: Target[];
};
export type Catalog = Record<TargetType, { id: string; name: string }[]>;

/** Shortcuts that only open a "launching soon" page. The new Home does not show them. */
export const NOT_LIVE: ShortcutAction[] = ['instant', 'dineout', 'scenes'];
