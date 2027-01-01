import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function safeTz(tz: string | null | undefined): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(new Date());
    return tz;
  } catch {
    return "UTC";
  }
}

export function fmtDate(iso: string | null | undefined, tz: string, pattern = "dd MMM yyyy"): string {
  if (!iso) return "—";
  try {
    return formatInTimeZone(new Date(iso), safeTz(tz), pattern);
  } catch {
    return "—";
  }
}

export function fmtDateTime(iso: string | null | undefined, tz: string, pattern = "dd MMM · h:mm a"): string {
  return fmtDate(iso, tz, pattern);
}

export function fmtTime(iso: string | null | undefined, tz: string): string {
  return fmtDate(iso, tz, "h:mm a");
}

/** Converts a `datetime-local` value (wall time in the user's timezone) to a UTC ISO string. */
export function localInputToIso(value: string, tz: string): string | null {
  if (!value) return null;
  const date = fromZonedTime(value, safeTz(tz));
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

/** Converts a UTC ISO string into a `datetime-local` value in the user's timezone. */
export function isoToLocalInput(iso: string | null | undefined, tz: string): string {
  if (!iso) return "";
  try {
    return formatInTimeZone(new Date(iso), safeTz(tz), "yyyy-MM-dd'T'HH:mm");
  } catch {
    return "";
  }
}

export function relativeTime(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "";
  const target = new Date(iso).getTime();
  if (Number.isNaN(target)) return "";
  const diffSec = Math.round((target - now.getTime()) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 45) return "just now";
  if (abs < 3600) return rtf.format(Math.round(diffSec / 60), "minute");
  if (abs < 86_400) return rtf.format(Math.round(diffSec / 3600), "hour");
  if (abs < 86_400 * 30) return rtf.format(Math.round(diffSec / 86_400), "day");
  if (abs < 86_400 * 365) return rtf.format(Math.round(diffSec / (86_400 * 30)), "month");
  return rtf.format(Math.round(diffSec / (86_400 * 365)), "year");
}

export function formatBytes(bytes: number | null | undefined): string {
  if (!bytes || bytes <= 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}
