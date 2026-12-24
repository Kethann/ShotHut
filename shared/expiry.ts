import { APP_TZ } from "@/shared/utils";

/**
 * Album / event expiry presets, shared by server actions and the UI.
 * A null expires_at means "No expiry": the album or gallery stays online until the studio removes it.
 */
export type ExpiryPreset = "6m" | "1y" | "2y" | "7d" | "30d";

/** A preset, or no end date at all. */
export type ExpiryChoice = ExpiryPreset | "never";
export const NO_EXPIRY_LABEL = "No expiry";

/** Furthest a date picked by hand may be (renewals can extend further, one step at a time). */
export const MAX_EXPIRY_YEARS = 3;

export const ALBUM_PRESETS: { id: ExpiryPreset; label: string }[] = [
  { id: "6m", label: "+6 Months" },
  { id: "1y", label: "+1 Year" },
  { id: "2y", label: "+2 Years" },
];

export const EVENT_PRESETS: { id: ExpiryPreset; label: string }[] = [
  { id: "7d", label: "+7 Days" },
  { id: "30d", label: "+30 Days" },
  { id: "6m", label: "+6 Months" },
  { id: "1y", label: "+1 Year" },
];

/** Extends from the current expiry when it is still in the future, otherwise from now. */
export function applyPreset(preset: ExpiryPreset, current: string | null): Date {
  const base = new Date(Math.max(Date.now(), current ? new Date(current).getTime() : 0));
  const d = new Date(base);
  if (preset === "6m") d.setMonth(d.getMonth() + 6);
  if (preset === "1y") d.setFullYear(d.getFullYear() + 1);
  if (preset === "2y") d.setFullYear(d.getFullYear() + 2);
  if (preset === "7d") d.setDate(d.getDate() + 7);
  if (preset === "30d") d.setDate(d.getDate() + 30);
  return d;
}

export type ExpiryBucket = "lifetime" | "active" | "expiring" | "expired";

export function expiryBucket(expiresAt: string | null, soonDays = 15): ExpiryBucket {
  if (!expiresAt) return "lifetime";
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (ms <= 0) return "expired";
  if (ms <= soonDays * 86_400_000) return "expiring";
  return "active";
}

export function countdownLabel(expiresAt: string | null): string {
  if (!expiresAt) return NO_EXPIRY_LABEL;
  const ms = new Date(expiresAt).getTime() - Date.now();
  const days = Math.ceil(Math.abs(ms) / 86_400_000);
  if (ms <= 0) return days <= 1 ? "Expired today" : `Expired ${days}d ago`;
  if (ms < 86_400_000) return `${Math.max(1, Math.round(ms / 3_600_000))}h left`;
  return `${days}d left`;
}

const wallFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: APP_TZ,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
function wall(d: Date): Record<string, string> {
  return Object.fromEntries(wallFmt.formatToParts(d).map((p) => [p.type, p.value]));
}

/** <input type="datetime-local"> value for a Date: wall-clock time in the business time zone (same on server and browser). */
export function toLocalInput(d: Date | null): string {
  if (!d) return "";
  const o = wall(d);
  return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`;
}

/** The reverse of toLocalInput: a datetime-local value (business time zone) → the exact instant. */
export function fromLocalInput(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(s);
  if (!m) return null;
  const asUtc = Date.UTC(+m[1]!, +m[2]! - 1, +m[3]!, +m[4]!, +m[5]!);
  const o = wall(new Date(asUtc));
  const offset = Date.UTC(+o.year!, +o.month! - 1, +o.day!, +o.hour!, +o.minute!) - asUtc;
  return new Date(asUtc - offset);
}

/** That day, at its end: stays the same for the whole day, so server and browser render the same default. */
export function endOfDayInput(d: Date): string {
  return `${toLocalInput(d).slice(0, 10)}T23:59`;
}

/** Start of today in the business time zone (the picker's minimum). */
export function startOfTodayInput(): string {
  return `${toLocalInput(new Date()).slice(0, 10)}T00:00`;
}
