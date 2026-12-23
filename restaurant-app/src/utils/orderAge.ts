/** A new order that has waited this long is marked "Waiting". The app never calls an order late: no time was promised. */
export const WAITING_AFTER_MINUTES = 5;

const minutesSince = (time: string, now: number) => Math.max(0, Math.floor((now - new Date(time).getTime()) / 60000));

export function orderAge(time: string, now = Date.now()): string {
  const minutes = minutesSince(time, now);
  if (!Number.isFinite(minutes)) return 'Time unavailable';
  if (minutes < 1) return 'Just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} hr ago`;
  return `${Math.floor(minutes / 1440)} d ago`;
}

export function isWaiting(order: { status: string; createdAt: string; placedAt?: string | null }, now = Date.now()): boolean {
  return order.status === 'placed' && minutesSince(order.placedAt ?? order.createdAt, now) >= WAITING_AFTER_MINUTES;
}
