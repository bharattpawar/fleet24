import type { OperatingHour } from '../types';

export const DAYS_OF_WEEK = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Times travel as "09:00". The server answers with seconds ("09:00:00"), which nobody sets here. */
const short = (time: string) => time.slice(0, 5);

const QUARTERS = Array.from({ length: 96 }, (_, step) =>
  `${String(Math.floor(step / 4)).padStart(2, '0')}:${String((step % 4) * 15).padStart(2, '0')}`);

/** "21:30:00" becomes "9:30 PM". */
export function displayTime(time: string): string {
  const [hours, minutes] = short(time).split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes)) return time;
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}

/** Every 15 minutes. A time saved earlier stays in the list, and a shop may close at the very end of the day. */
export function timeOptions(kind: 'open' | 'close', current: string): string[] {
  const all = new Set([...QUARTERS, short(current)]);
  if (kind === 'close') {
    all.delete('00:00');
    all.add('23:59');
  }
  return [...all].sort();
}

export const sameTime = (a: string, b: string) => short(a) === short(b);

/** The server needs a day to close after it opens, on the same date. */
export function dayError(day: OperatingHour): string | undefined {
  return !day.isClosed && short(day.openTime) >= short(day.closeTime) ? 'Closing time must be after opening time.' : undefined;
}

/** Used when an outlet has no hours yet. */
export const defaultSchedule = (): OperatingHour[] =>
  DAYS_OF_WEEK.map((_, dayOfWeek) => ({ dayOfWeek, openTime: '09:00', closeTime: '23:00', isClosed: false }));

export function copyToAllDays(schedule: OperatingHour[], from: OperatingHour): OperatingHour[] {
  return schedule.map((day) => ({ ...day, openTime: from.openTime, closeTime: from.closeTime, isClosed: false }));
}

/** What the server is sent: a day that was not touched goes back exactly as it came. */
export const toHoursPayload = (schedule: OperatingHour[]) => schedule.map((day) => ({
  dayOfWeek: day.dayOfWeek,
  openTime: day.openTime,
  closeTime: day.closeTime,
  isClosed: day.isClosed || false,
}));
