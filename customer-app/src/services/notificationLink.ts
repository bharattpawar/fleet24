export type NotificationTarget = { page: 'home' | 'grocery' | 'orders' } | { page: 'outlet'; outletId: string };

/** The page a tapped notification opens. Unknown or broken data just opens the app. */
export function notificationTarget(data: Record<string, unknown> | null | undefined): NotificationTarget | null {
  if (!data) return null;
  if (typeof data.orderId === 'string' && data.orderId) return { page: 'orders' };
  if (data.type !== 'announcement') return null;
  if (data.link === 'outlet') return typeof data.outletId === 'string' && data.outletId ? { page: 'outlet', outletId: data.outletId } : null;
  if (data.link === 'home' || data.link === 'grocery' || data.link === 'orders') return { page: data.link };
  return null;
}
