/**
 * The ShotHut mark, drawn on a 48 × 48 grid: a photo print shaped like a little hut (a gable roof over a print),
 * a camera lens set in it, and a gold spark. Shared by the on-page logo (frontend/components/ui/brand-mark.tsx, in the
 * studio's theme colours) and the generated tab / home-screen icon (app/api/manifest/[studioSlug]/icon).
 */
export const MARK = {
  /** The hut-shaped print: a roof that meets the walls with soft corners, and a gently rounded base. */
  hut: "M24 11.2c.7 0 1.3.25 1.8.7l9.1 8.4c.6.55.9 1.3.9 2.1V34a3 3 0 0 1-3 3H15.2a3 3 0 0 1-3-3V22.4c0-.8.3-1.55.9-2.1l9.1-8.4c.5-.45 1.1-.7 1.8-.7z",
  /** The lens, centred in the walls of the hut. */
  lens: { cx: 24, cy: 27.6, r: 6.1 },
  pupil: { cx: 24, cy: 27.6, r: 2.7 },
  glint: { cx: 22.1, cy: 25.7, r: 1.05 },
  /** A four-point spark, the moment the shutter fires. */
  spark: "M38.2 6.4l1.05 2.75 2.75 1.05-2.75 1.05-1.05 2.75-1.05-2.75-2.75-1.05 2.75-1.05z",
} as const;

/** ShotHut's own colours, for places without CSS (the generated app icon). */
export const MARK_COLOURS = { brand: "#9a48c8", brand2: "#4b1766", gold: "#e2bd78", goldLight: "#f7e2b2", ink: "#2b0f3a" } as const;

/** The mark as a standalone SVG document, in ShotHut's colours. `square` fills the corners too, for launcher icons
 * that apply their own mask (a transparent corner would show as a black or white notch). */
export function markSvg({ square = false }: { square?: boolean } = {}): string {
  const rx = square ? 0 : 13;
  const c = MARK_COLOURS;
  const { lens, pupil, glint } = MARK;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48">
<defs>
<linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.brand}"/><stop offset="1" stop-color="${c.brand2}"/></linearGradient>
<radialGradient id="sheen" cx="0.25" cy="0.1" r="0.9"><stop offset="0" stop-color="#fff" stop-opacity="0.28"/><stop offset="0.55" stop-color="#fff" stop-opacity="0"/></radialGradient>
<linearGradient id="gold" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c.goldLight}"/><stop offset="1" stop-color="${c.gold}"/></linearGradient>
<linearGradient id="spark" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffbf0"/><stop offset="1" stop-color="#f3d9a0"/></linearGradient>
</defs>
<rect width="48" height="48" rx="${rx}" fill="url(#bg)"/>
<rect width="48" height="48" rx="${rx}" fill="url(#sheen)"/>
<path d="${MARK.hut}" fill="#000" fill-opacity="0.22" transform="translate(0 1.4)"/>
<path d="${MARK.hut}" fill="#fffaf2"/>
<circle cx="${lens.cx}" cy="${lens.cy}" r="${lens.r}" fill="url(#gold)"/>
<circle cx="${lens.cx}" cy="${lens.cy}" r="${lens.r - 1.6}" fill="none" stroke="${c.ink}" stroke-opacity="0.25" stroke-width="0.8"/>
<circle cx="${pupil.cx}" cy="${pupil.cy}" r="${pupil.r}" fill="${c.ink}"/>
<circle cx="${glint.cx}" cy="${glint.cy}" r="${glint.r}" fill="#fff" fill-opacity="0.9"/>
<path d="${MARK.spark}" fill="#000" fill-opacity="0.2" transform="translate(0 0.8)"/>
<path d="${MARK.spark}" fill="url(#spark)"/>
</svg>`;
}
