import type { RiderEarningRecord } from '../api/riderApi';
import type { GpsStatus } from '../services/locationService';

/** What a screen says when the server has no value. Never a sample value. */
export const NOT_ADDED = 'Not added';

export const orNotAdded = (value?: string | null): string => value?.trim() || NOT_ADDED;

const positive = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

/** "2.4 km", or null when the server has no distance. */
export function tripDistance(km: unknown): string | null {
  const number = positive(km);
  return number === null ? null : `${number.toFixed(1)} km`;
}

/** Straight-line distance from the rider to a stop, or null unless both points are known. */
export function distanceAway(from: { latitude: number; longitude: number } | null | undefined, to: { latitude: number; longitude: number } | null): string | null {
  if (!from?.latitude || !from.longitude || !to) return null;
  const latKm = (to.latitude - from.latitude) * 111.32;
  const lonKm = (to.longitude - from.longitude) * 111.32 * Math.cos((from.latitude * Math.PI) / 180);
  const km = Math.sqrt(latKm * latKm + lonKm * lonKm);
  return km < 1 ? `${Math.round(km * 1000)} m away` : `${km.toFixed(1)} km away`;
}

/** "CONFIRM ARRIVAL AT SHOP" as "Confirm arrival at shop": easier to read in a hurry. */
export const sentenceCase = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();

/** GPS in words the rider can act on. */
export function gpsState(status: GpsStatus): { label: string; isGood: boolean; isOff: boolean } {
  switch (status) {
    case 'active':
      return { label: 'GPS ready', isGood: true, isOff: false };
    case 'permission_denied':
    case 'services_disabled':
      return { label: 'Location off', isGood: false, isOff: true };
    case 'stale':
      return { label: 'GPS is not updating', isGood: false, isOff: false };
    case 'error':
      return { label: 'No GPS', isGood: false, isOff: false };
    default:
      return { label: 'Finding GPS', isGood: false, isOff: false };
  }
}

export interface EarningDetails {
  amount: string | null;
  orderNumber: string | null;
  distance: string | null;
  /** Only the parts of the pay that the server sent. */
  parts: { label: string; amount: string }[];
}

/** The server keeps the pay breakdown in `metadata`; the flat names are the older shape. */
export function earningDetails(record: RiderEarningRecord): EarningDetails {
  const meta = record.metadata ?? {};
  const amount = record.earningAmount ?? record.amount;
  const km = positive(record.distanceMeters) !== null ? Number(record.distanceMeters) / 1000 : positive(meta.distanceUsedKm);
  const parts: [string, unknown][] = [
    ['Base', record.baseFare ?? meta.baseFare],
    ['Distance', record.distancePay ?? meta.distanceEarning],
    ['Extra', record.surgePay ?? meta.incentives],
    ['Waiting', meta.waitingTimeEarning],
    ['Tip', record.tipAmount],
  ];
  return {
    amount: amount !== undefined && Number.isFinite(Number(amount)) ? Number(amount).toFixed(2) : null,
    orderNumber: record.orderNumber || (meta.orderNumber ? String(meta.orderNumber) : null),
    distance: tripDistance(km),
    parts: parts.flatMap(([label, value]) => {
      const number = positive(value);
      return number === null ? [] : [{ label, amount: number.toFixed(2) }];
    }),
  };
}

const dayStart = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** Keeps the server's order and starts a new group whenever the day changes. */
export function groupByDay<T extends { createdAt: string }>(records: T[], now = new Date()): { key: string; label: string | null; items: T[] }[] {
  const days: { key: string; label: string | null; items: T[] }[] = [];
  for (const record of records) {
    const date = new Date(record.createdAt);
    const isKnown = !Number.isNaN(date.getTime());
    const key = isKnown ? String(dayStart(date)) : 'unknown';
    const last = days.at(-1);
    if (last?.key === key) {
      last.items.push(record);
      continue;
    }
    const daysAgo = Math.round((dayStart(now) - dayStart(date)) / 86_400_000);
    const label = !isKnown ? null
      : daysAgo === 0 ? 'Today'
      : daysAgo === 1 ? 'Yesterday'
      : date.toLocaleDateString('en-IN', { day: 'numeric', month: 'long', ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }) });
    days.push({ key, label, items: [record] });
  }
  return days;
}

/** Why this amount cannot be withdrawn, or null when it can. */
export function payoutProblem(amount: string, available: number): string | null {
  const number = parseFloat(amount);
  if (Number.isNaN(number) || number <= 0) return 'Please enter a valid payout amount.';
  if (number > available) return `You can withdraw up to ₹${available.toFixed(2)}.`;
  return null;
}
