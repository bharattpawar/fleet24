import type { RiderEarningRecord } from '../api/riderApi';

/** What a screen says when the server has no value. Never a sample value. */
export const NOT_ADDED = 'Not added';

export const orNotAdded = (value?: string | null): string => value?.trim() || NOT_ADDED;

const positive = (value: unknown): number | null => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};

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
    distance: km ? `${km.toFixed(1)} km` : null,
    parts: parts.flatMap(([label, value]) => {
      const number = positive(value);
      return number === null ? [] : [{ label, amount: number.toFixed(2) }];
    }),
  };
}
