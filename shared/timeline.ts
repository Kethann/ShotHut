/** Client-safe timeline grouping: calendar days, split into chapters at gaps longer than 45 minutes. */
import { APP_TZ } from "@/shared/utils";

export const CHAPTER_GAP_MS = 45 * 60 * 1000;

export interface TimelineItem {
  id: string;
  taken_at: string;
}

export interface Chapter<T extends TimelineItem> {
  /** taken_at of the first photo — the stable key used to save a custom title */
  startsAt: string;
  day: string;
  title: string;
  custom: boolean;
  timeRange: string;
  photos: T[];
}

// Event time, not the viewer's: a guest abroad still sees "Evening · 7:30 pm" for the sangeet.
const dayFmt = new Intl.DateTimeFormat("en-IN", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: APP_TZ });
const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: APP_TZ });
const hourFmt = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone: APP_TZ });

export function autoChapterTitle(d: Date): string {
  const h = Number(hourFmt.format(d));
  if (h >= 4 && h < 11) return "Morning";
  if (h >= 11 && h < 16) return "Afternoon";
  if (h >= 16 && h < 20) return "Evening";
  return "Night";
}

export function groupChapters<T extends TimelineItem>(photos: T[], titles: { starts_at: string; title: string }[]): Chapter<T>[] {
  const custom = new Map(titles.map((t) => [Date.parse(t.starts_at), t.title]));
  const out: Chapter<T>[] = [];
  let cur: Chapter<T> | null = null;
  let prevT = 0;
  let prevDay = "";
  for (const p of photos) {
    const t = Date.parse(p.taken_at);
    const d = new Date(t);
    const day = dayFmt.format(d);
    if (!cur || day !== prevDay || t - prevT > CHAPTER_GAP_MS) {
      const name = custom.get(t);
      cur = { startsAt: p.taken_at, day, title: name ?? autoChapterTitle(d), custom: !!name, timeRange: "", photos: [] };
      out.push(cur);
    }
    cur.photos.push(p);
    prevT = t;
    prevDay = day;
  }
  for (const c of out) {
    const a = new Date(c.photos[0]!.taken_at);
    const b = new Date(c.photos[c.photos.length - 1]!.taken_at);
    const ta = timeFmt.format(a);
    const tb = timeFmt.format(b);
    c.timeRange = ta === tb ? ta : `${ta} – ${tb}`;
  }
  return out;
}
