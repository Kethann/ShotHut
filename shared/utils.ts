import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/**
 * The business time zone. Every date/time shown is formatted in it, so the server (often UTC)
 * and the browser render identical text, and an event's photos show the time where they were taken.
 */
export const APP_TZ = process.env.NEXT_PUBLIC_TIMEZONE || "Asia/Kolkata";

const dateFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: APP_TZ });
const calendarFmt = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function formatDate(iso: string): string {
  // Calendar dates ('YYYY-MM-DD') are plain days: format them as-is, never shifted by a time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return calendarFmt.format(new Date(`${iso}T00:00:00Z`));
  return dateFmt.format(new Date(iso));
}

export function daysUntil(iso: string): number {
  return Math.ceil((new Date(iso).getTime() - Date.now()) / 86_400_000);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Accepts "+91 98xxx", "98xxx" → digits with country code, for wa.me links */
export function normaliseWhatsapp(n: string): string {
  const digits = n.replace(/\D/g, "");
  return digits.length === 10 ? `91${digits}` : digits;
}

export function ctaHref(kind: string, value: string): string {
  switch (kind) {
    case "whatsapp":
      return `https://wa.me/${normaliseWhatsapp(value)}`;
    case "call":
      return `tel:${value.replace(/[^\d+]/g, "")}`;
    case "instagram":
      return `https://instagram.com/${value.replace(/^@/, "")}`;
    default:
      return /^https?:\/\//i.test(value) ? value : `https://${value}`;
  }
}

export function errorMessage(e: unknown): string {
  if (e instanceof Error) return e.message;
  if (typeof e === "object" && e && "message" in e && typeof (e as { message: unknown }).message === "string")
    return (e as { message: string }).message;
  return String(e);
}
