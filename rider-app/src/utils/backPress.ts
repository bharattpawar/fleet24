/** How long the "press back again" message counts. */
export const BACK_AGAIN_MS = 2500;

/**
 * Android back inside the rider app: another tab goes Home first, and a rider in the middle of a
 * delivery has to press twice, so a stray press never closes the app.
 */
export function backAction({ tab, isDelivering, lastPress, now }: {
  tab: string;
  isDelivering: boolean;
  /** When the last press on Home was, or 0. */
  lastPress: number;
  now: number;
}): 'home' | 'ask' | 'leave' {
  if (tab !== 'home') return 'home';
  if (isDelivering && now - lastPress > BACK_AGAIN_MS) return 'ask';
  return 'leave';
}
