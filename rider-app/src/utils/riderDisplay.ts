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
