/** AI-sort buckets shown on the studio home. Shared by the server queries and the client UI. */
export type InsightCategory = "best" | "group" | "couple" | "portrait" | "scenery" | "eyes_closed" | "blurry" | "duplicates" | "exposure";

export interface InsightCategoryInfo {
  id: InsightCategory;
  label: string;
  hint: string;
  /** a "fix it" bucket: offered for bulk clean-up */
  cleanup: boolean;
}

export const INSIGHT_CATEGORIES: InsightCategoryInfo[] = [
  { id: "best", label: "Best shots", hint: "Sharp, well lit, eyes open, no repeats", cleanup: false },
  { id: "group", label: "Group", hint: "Three or more people", cleanup: false },
  { id: "couple", label: "Couple", hint: "Exactly two people", cleanup: false },
  { id: "portrait", label: "Portraits", hint: "One person in frame", cleanup: false },
  { id: "scenery", label: "Décor & details", hint: "No faces: venue, décor, rings, food", cleanup: false },
  { id: "eyes_closed", label: "Closed eyes", hint: "Someone blinked", cleanup: true },
  { id: "blurry", label: "Blurry", hint: "Soft focus or camera shake", cleanup: true },
  { id: "duplicates", label: "Duplicates", hint: "Near-identical frames; the sharpest one is kept", cleanup: true },
  { id: "exposure", label: "Too dark / bright", hint: "Under- or over-exposed", cleanup: true },
];

export const isInsightCategory = (v: unknown): v is InsightCategory => INSIGHT_CATEGORIES.some((c) => c.id === v);

/** Where a photo flies to in the home animation: its single most useful bucket. */
export function primaryCategory(p: InsightFlags): InsightCategory {
  if (p.blurry) return "blurry";
  if (p.eyes_closed) return "eyes_closed";
  if (p.duplicate) return "duplicates";
  if (p.exposure) return "exposure";
  if (p.face_count >= 3) return "group";
  if (p.face_count === 2) return "couple";
  if (p.face_count === 1) return "portrait";
  return "scenery";
}

export interface InsightFlags {
  blurry: boolean;
  eyes_closed: boolean;
  duplicate: boolean;
  exposure: boolean;
  face_count: number;
}

export interface InsightPhoto extends InsightFlags {
  id: string;
  event_id: string;
  thumb_url: string;
  full_res_url: string;
  captured_at: string;
}

export interface InsightSummary {
  counts: Record<InsightCategory, number>;
  /** up to 3 thumbs per bucket for the stacked previews */
  samples: Record<InsightCategory, string[]>;
  /** latest analysed photos, for the sorting animation */
  recent: InsightPhoto[];
  analysed: number;
  /** waiting for (or in) analysis */
  pending: number;
  /** analysed by an older version: can be re-checked for closed eyes etc. */
  outdated: number;
  events: { id: string; title: string }[];
}
