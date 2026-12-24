import { useId } from "react";
import { MARK } from "@/shared/brand-mark-shape";
import { cn } from "@/shared/utils";

/**
 * Default logo for studios without their own: the ShotHut mark, a hut-shaped photo print with a camera lens in it
 * and a gold spark. Drawn in the studio's brand colours (--brand / --brand-2 / --gold), so it matches every theme.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  const { lens, pupil, glint } = MARK;
  return (
    <svg viewBox="0 0 48 48" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand)" />
          <stop offset="1" stopColor="var(--brand-2)" />
        </linearGradient>
        <radialGradient id={`${id}-sheen`} cx="0.25" cy="0.1" r="0.9">
          <stop offset="0" stopColor="#fff" stopOpacity="0.28" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-gold`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#f7e2b2" />
          <stop offset="1" stopColor="var(--gold, #e2bd78)" />
        </linearGradient>
        {/* the spark is always a light cream gold, so it shows on every tile colour, gold tiles included */}
        <linearGradient id={`${id}-spark`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fffbf0" />
          <stop offset="1" stopColor="#f3d9a0" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="13" fill={`url(#${id}-bg)`} />
      <rect width="48" height="48" rx="13" fill={`url(#${id}-sheen)`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="12.5" fill="none" stroke="#fff" strokeOpacity="0.16" />
      {/* the hut-shaped print, lifted off the tile by a soft shadow */}
      <path d={MARK.hut} fill="#000" fillOpacity="0.22" transform="translate(0 1.4)" />
      <path d={MARK.hut} fill="#fffaf2" />
      {/* the lens */}
      <circle cx={lens.cx} cy={lens.cy} r={lens.r} fill={`url(#${id}-gold)`} />
      <circle cx={lens.cx} cy={lens.cy} r={lens.r - 1.6} fill="none" stroke="var(--brand-2)" strokeOpacity="0.35" strokeWidth="0.8" />
      <circle cx={pupil.cx} cy={pupil.cy} r={pupil.r} fill="var(--brand-2)" />
      <circle cx={glint.cx} cy={glint.cy} r={glint.r} fill="#fff" fillOpacity="0.9" />
      {/* the spark */}
      <path d={MARK.spark} fill="#000" fillOpacity="0.2" transform="translate(0 0.8)" />
      <path d={MARK.spark} fill={`url(#${id}-spark)`} />
    </svg>
  );
}
