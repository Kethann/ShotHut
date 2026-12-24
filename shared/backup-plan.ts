/**
 * Event backup layout: which folder every original photo goes into, the photo index (CSV), the README,
 * and how the files split into downloadable parts. Pure, so it's unit-tested (scripts/tests/check-logic.mjs).
 *
 * Sorting uses what the photo AI already worked out:
 *   moments  chapters (a new one after a 45-minute gap or a new day), keepers first; extra burst frames,
 *            blurry frames and closed eyes go into a "Review" folder inside the moment. Nothing is dropped.
 *   people   one folder per recognised person (bride and groom first); a photo with three people is in
 *            three folders. Photos with nobody recognised, or not yet scanned, get their own folders.
 *   date     one folder per day, nothing else.
 */
import { groupChapters } from "@/shared/timeline";
import { APP_TZ } from "@/shared/utils";

export type BackupMode = "moments" | "people" | "date";
export const BACKUP_MODES: BackupMode[] = ["moments", "people", "date"];
/** Each download part stays under this, so it finishes reliably and opens in every unzip tool. */
export const PART_BYTES = 2 * 1024 ** 3;

export interface BackupPhoto {
  id: string;
  key: string;
  bytes: number;
  original_filename: string | null;
  taken_at: string;
  width: number;
  height: number;
  burst_group_id: string | null;
  is_burst_cover: boolean;
  sharpness_score: number;
  eyes_closed_count: number;
  index_status: string;
  /** person_cluster ids seen in this photo */
  people: string[];
}

export interface BackupPerson {
  id: string;
  label: string | null;
  role_tag: string | null;
  is_hidden: boolean;
  photo_count: number;
}

export interface BackupFile {
  path: string;
  photoId: string;
  key: string;
  bytes: number;
  date: string;
}

export interface BackupPlan {
  root: string;
  files: BackupFile[];
  readme: string;
  csv: string;
  parts: { files: BackupFile[]; bytes: number }[];
  totalBytes: number;
  photoCount: number;
}

const ROLE_NAMES: Record<string, string> = { bride: "Bride", groom: "Groom", family: "Family", guest: "Guest" };

/** Folder / file name part: no characters Windows or phones reject, no ":" (times use "."), short. */
export function cleanName(s: string, max = 70): string {
  return s
    .replace(/:/g, ".")
    .replace(/[\\/*?"<>|\u0000-\u001f]+/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[. ]+$/, "")
    .slice(0, max)
    .trim();
}

const timeFmt = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: APP_TZ });
const dayFmt = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: APP_TZ });
const isoDayFmt = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: APP_TZ });
const stampFmt = new Intl.DateTimeFormat("en-CA", {
  year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZone: APP_TZ,
});
const t = (iso: string) => timeFmt.format(new Date(iso)).replace(/:/g, ".");
const stamp = (iso: string) => stampFmt.format(new Date(iso)).replace(",", "");

function ext(key: string): string {
  const e = key.split(".").pop()?.toLowerCase() ?? "";
  return /^(jpe?g|png|webp)$/.test(e) ? (e === "jpeg" ? "jpg" : e) : "jpg";
}

/** Why a photo is set aside for review (moments mode), or "" for a keeper. */
export function reviewReason(p: BackupPhoto, blurCut: number): string {
  if (p.index_status !== "done") return "";
  if (p.burst_group_id && !p.is_burst_cover) return "extra burst frame";
  if (p.eyes_closed_count > 0) return "eyes closed";
  if (p.sharpness_score < blurCut) return "blurry";
  return "";
}

/** The 20th-percentile sharpness among scanned photos: the same "blurry" line the gallery's Highlights uses. */
export function blurCutoff(photos: BackupPhoto[]): number {
  const s = photos.filter((p) => p.index_status === "done").map((p) => p.sharpness_score).sort((a, b) => a - b);
  if (s.length < 5) return -Infinity; // too few to judge
  const pos = 0.2 * (s.length - 1);
  const lo = Math.floor(pos);
  return s[lo]! + (s[Math.min(lo + 1, s.length - 1)]! - s[lo]!) * (pos - lo);
}

export function personNames(people: BackupPerson[]): Map<string, string> {
  const order = [...people].sort(
    (a, b) => Number(["bride", "groom"].includes(b.role_tag ?? "")) - Number(["bride", "groom"].includes(a.role_tag ?? "")) || b.photo_count - a.photo_count,
  );
  const names = new Map<string, string>();
  const taken = new Set<string>();
  let n = 0;
  for (const p of order) {
    n++;
    const base = cleanName(p.label?.trim() || (p.role_tag ? ROLE_NAMES[p.role_tag] ?? "" : "") || `Person ${String(n).padStart(3, "0")}`, 50);
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) name = `${base} ${k}`;
    taken.add(name.toLowerCase());
    names.set(p.id, `${String(n).padStart(3, "0")} ${name}${p.is_hidden ? " (hidden in gallery)" : ""}`);
  }
  return names;
}

function csvCell(v: string | number): string {
  const s = String(v);
  return /[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s;
}

export function buildBackupPlan(opts: {
  mode: BackupMode;
  eventTitle: string;
  studioName: string;
  photos: BackupPhoto[];
  people: BackupPerson[];
  chapterTitles: { starts_at: string; title: string }[];
  asOf: string;
  partBytes?: number;
}): BackupPlan {
  const partBytes = opts.partBytes ?? PART_BYTES;
  const root = cleanName(`${opts.eventTitle} - ${opts.studioName}`, 90) || "ShotHut backup";
  const photos = [...opts.photos].sort((a, b) => Date.parse(a.taken_at) - Date.parse(b.taken_at) || a.id.localeCompare(b.id));
  const width = Math.max(4, String(photos.length).length);
  const seq = new Map(photos.map((p, i) => [p.id, String(i + 1).padStart(width, "0")]));
  const fileName = (p: BackupPhoto) => {
    const base = cleanName((p.original_filename ?? "").replace(/\.[^.]+$/, ""), 60) || p.id.slice(0, 8);
    return `${seq.get(p.id)} ${base}.${ext(p.key)}`;
  };
  const names = personNames(opts.people);
  const blurCut = blurCutoff(photos);
  const chapters = groupChapters(photos, opts.chapterTitles);
  const multiDay = new Set(chapters.map((c) => c.day)).size > 1;
  const momentOf = new Map<string, string>();
  chapters.forEach((c, i) => {
    const a = t(c.photos[0]!.taken_at);
    const b = t(c.photos[c.photos.length - 1]!.taken_at);
    const when = a === b ? a : `${a} - ${b}`;
    const day = multiDay ? `${dayFmt.format(new Date(c.photos[0]!.taken_at))} ` : "";
    const folder = cleanName(`${String(i + 1).padStart(2, "0")} ${day}${c.title} (${when})`, 80);
    for (const p of c.photos) momentOf.set(p.id, folder);
  });

  const files: BackupFile[] = [];
  const add = (folder: string, p: BackupPhoto) =>
    files.push({ path: `${root}/${folder}/${fileName(p)}`, photoId: p.id, key: p.key, bytes: p.bytes, date: p.taken_at });

  for (const p of photos) {
    if (opts.mode === "date") add(isoDayFmt.format(new Date(p.taken_at)), p);
    else if (opts.mode === "moments") {
      const why = reviewReason(p, blurCut);
      add(why ? `${momentOf.get(p.id)}/Review - blurry, eyes closed, extra frames` : momentOf.get(p.id)!, p);
    } else {
      const known = p.people.filter((id) => names.has(id));
      if (known.length) for (const id of known) add(`People/${names.get(id)}`, p);
      else add(p.index_status === "done" ? "Nobody recognised" : "Not scanned yet", p);
    }
  }

  // One pass: big events have tens of thousands of files (people mode repeats group photos).
  const pathsOf = new Map<string, string[]>();
  for (const f of files) {
    const list = pathsOf.get(f.photoId);
    const rel = f.path.slice(root.length + 1);
    if (list) list.push(rel);
    else pathsOf.set(f.photoId, [rel]);
  }
  const csv = [
    ["File", "Original name", "Taken", "Moment", "People", "Set aside because", "Width", "Height"].join(","),
    ...photos.map((p) =>
      [
        (pathsOf.get(p.id) ?? []).join(" | "),
        p.original_filename ?? "",
        stamp(p.taken_at),
        momentOf.get(p.id) ?? "",
        p.people.map((id) => names.get(id)?.replace(/^\d+ /, "")).filter(Boolean).join("; "),
        reviewReason(p, blurCut),
        p.width,
        p.height,
      ]
        .map(csvCell)
        .join(","),
    ),
  ].join("\r\n");

  const totalBytes = files.reduce((s, f) => s + f.bytes, 0);
  const how: Record<BackupMode, string> = {
    moments:
      "By moment: a folder for each part of the day (a new moment starts after a 45-minute break or on a new day).\r\n" +
      "Inside each, the best photos. Extra frames from bursts, blurry frames and closed eyes are in its\r\n" +
      "\"Review\" folder: nothing is left out, check them before deleting.",
    people:
      "By person: a folder for each person the face scan recognised (bride and groom first). A photo with\r\n" +
      "several people is in each of their folders. \"Nobody recognised\" has scenery, details and crowds.",
    date: "By date: one folder per day.",
  };
  const readme = [
    `${opts.eventTitle}`,
    `Backup from ${opts.studioName}, made with ShotHut on ${stamp(opts.asOf)} (${APP_TZ}).`,
    "",
    `${photos.length} original photos (full resolution, no watermark), ${(totalBytes / 1024 ** 3).toFixed(2)} GB.`,
    "",
    how[opts.mode],
    "",
    "File names start with a number in the order the photos were taken.",
    "photo-index.csv lists every photo with its time, moment and the people in it (opens in Excel or Sheets).",
    "If the backup came in several parts, extract them all into the same folder.",
    "",
  ].join("\r\n");

  const parts: BackupPlan["parts"] = [];
  let cur: BackupPlan["parts"][number] | null = null;
  for (const f of files) {
    if (!cur || (cur.files.length && cur.bytes + f.bytes > partBytes)) {
      cur = { files: [], bytes: 0 };
      parts.push(cur);
    }
    cur.files.push(f);
    cur.bytes += f.bytes;
  }
  if (!parts.length) parts.push({ files: [], bytes: 0 });
  return { root, files, readme, csv, parts, totalBytes, photoCount: photos.length };
}
