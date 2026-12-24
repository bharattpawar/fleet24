import { home } from './homeTheme';

/** On a phone the third card is cut off, to show that the row scrolls. */
export function homeCardWidth(width: number): number {
  if (width < 600) return Math.round((width - home.gutter - 2 * 10) / 2.4);
  const columns = Math.max(2, Math.floor(width / 240));
  return Math.floor((width - home.gutter * 2 - (columns - 1) * 10) / columns);
}

export function restaurantColumns(width: number): number {
  return width >= 1200 ? 4 : width >= 900 ? 3 : width >= 600 ? 2 : 1;
}
