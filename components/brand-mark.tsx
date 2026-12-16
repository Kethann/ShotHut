import { useId } from "react";
import { cn } from "@/lib/utils";

/**
 * Default logo for studios without their own: two stacked photo prints with a spark (the ShotHut mark).
 * Drawn in the studio's brand colours (--brand / --brand-2 / --gold), so it matches every theme.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 48 48" className={cn("shrink-0", className)} role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true}>
      <defs>
        <linearGradient id={`${id}-bg`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--brand)" />
          <stop offset="1" stopColor="var(--brand-2)" />
        </linearGradient>
        <linearGradient id={`${id}-ph`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--gold, var(--brand))" />
          <stop offset="1" stopColor="var(--brand)" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#${id}-bg)`} />
      <rect x="0.5" y="0.5" width="47" height="47" rx="13.5" fill="none" stroke="#fff" strokeOpacity="0.18" />
      {/* back print */}
      <g transform="rotate(-11 22 25)">
        <rect x="11" y="12" width="19" height="23" rx="2.6" fill="#fff" fillOpacity="0.32" />
      </g>
      {/* front print */}
      <g transform="rotate(7 27 25)">
        <rect x="16.5" y="12.5" width="19" height="23" rx="2.6" fill="#fff" />
        <rect x="18.5" y="14.5" width="15" height="13.5" rx="1.4" fill={`url(#${id}-ph)`} />
        <path d="M19.5 26.5l3.6-4.2 2.6 2.8 1.9-1.9 4.9 3.3z" fill="#fff" fillOpacity="0.55" />
      </g>
      {/* spark */}
      <path d="M37 7.5l1.25 3.25L41.5 12l-3.25 1.25L37 16.5l-1.25-3.25L32.5 12l3.25-1.25z" fill="var(--gold, #fff)" />
    </svg>
  );
}
