import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export const DATE_KEY_FORMAT = "yyyy-MM-dd";

export function isValidTimezone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return true;
  } catch {
    return false;
  }
}

export function safeTimezone(tz: string | null | undefined): string {
  return tz && isValidTimezone(tz) ? tz : "UTC";
}

export function localDateKey(value: string | Date, tz: string): string {
  return formatInTimeZone(new Date(value), safeTimezone(tz), DATE_KEY_FORMAT);
}

export function localTimeKey(value: string | Date, tz: string): string {
  return formatInTimeZone(new Date(value), safeTimezone(tz), "HH:mm");
}

export function formatInTz(value: string | Date, tz: string, pattern: string): string {
  return formatInTimeZone(new Date(value), safeTimezone(tz), pattern);
}

function parseDateKey(dateKey: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) throw new Error(`Invalid date key: ${dateKey}`);
  return { y: Number(match[1]), m: Number(match[2]), d: Number(match[3]) };
}

export function addDaysToDateKey(dateKey: string, days: number): string {
  const { y, m, d } = parseDateKey(dateKey);
  const date = new Date(Date.UTC(y, m - 1, d + days));
  return date.toISOString().slice(0, 10);
}

export function startOfLocalDay(dateKey: string, tz: string): Date {
  // fromZonedTime accepts "YYYY-MM-DD HH:mm:ss" interpreted in the target zone.
  return fromZonedTime(`${dateKey} 00:00:00`, safeTimezone(tz));
}

export function endOfLocalDay(dateKey: string, tz: string): Date {
  return startOfLocalDay(addDaysToDateKey(dateKey, 1), tz);
}

export function localDateTimeToUtc(dateKey: string, timeHHmm: string, tz: string): string {
  const normalizedTime = /^\d{2}:\d{2}$/.test(timeHHmm) ? `${timeHHmm}:00` : timeHHmm;
  return fromZonedTime(`${dateKey} ${normalizedTime}`, safeTimezone(tz)).toISOString();
}

export function utcToLocalInput(iso: string | null | undefined, tz: string): { date: string; time: string } {
  if (!iso) {
    const now = new Date();
    return { date: localDateKey(now, tz), time: localTimeKey(now, tz) };
  }
  return { date: localDateKey(iso, tz), time: localTimeKey(iso, tz) };
}

export function diffCalendarDays(fromKey: string, toKey: string): number {
  const a = parseDateKey(fromKey);
  const b = parseDateKey(toKey);
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / 86_400_000);
}

export function isoWeekKey(dateKey: string): string {
  const { y, m, d } = parseDateKey(dateKey);
  const date = new Date(Date.UTC(y, m - 1, d));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

export function getLocalHour(now: Date, tz: string): number {
  return Number(formatInTimeZone(now, safeTimezone(tz), "H"));
}

export function getLocalWeekday(now: Date, tz: string): number {
  // 1 = Monday ... 7 = Sunday
  return Number(formatInTimeZone(now, safeTimezone(tz), "i"));
}
