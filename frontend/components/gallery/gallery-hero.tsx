import { CalendarDays, Images, MapPin } from "lucide-react";
import { BrandMark } from "@/frontend/components/ui/brand-mark";
import { cn, formatDate } from "@/shared/utils";

/**
 * The top of a guest gallery (the page the event QR opens), in three layers:
 *   1. PlatformStrip: a slim ShotHut bar, so guests know where they are (hidden for white-label studios).
 *   2. StudioBar:     sticky; the studio's logo and name on the left, the event's own controls on the right.
 *   3. EventCover:    the event itself, set like an invitation: occasion, names, date, venue, photo count.
 */

/** Slim ShotHut bar above the studio's header. `href` null = white-label studio: nothing is shown. */
export function PlatformStrip({ href }: { href: string | null }) {
  if (!href) return null;
  return (
    <div className="border-b border-white/[0.06] bg-black/25">
      <div className="mx-auto flex h-9 max-w-6xl items-center justify-between px-4 2xl:max-w-7xl">
        <a href={href} className="flex items-center gap-1.5 text-white/75 transition hover:text-white" aria-label="ShotHut home">
          <BrandMark className="h-[18px] w-[18px]" />
          <span className="font-display text-[15px] leading-none tracking-[0.01em]">ShotHut</span>
        </a>
        <span className="text-[10px] font-semibold uppercase tracking-[0.22em] text-white/40">Live event gallery</span>
      </div>
    </div>
  );
}

/** The studio, as the host of the page: logo and name, with room on the right for live status and actions. */
export function StudioBar({ name, logo, children, className }: { name: string; logo: string | null; children?: React.ReactNode; className?: string }) {
  return (
    <header className={cn("glass-strong sticky top-0 z-30 border-x-0 border-t-0 safe-top md:rounded-b-3xl", className)}>
      <div className="flex items-center gap-3 px-4 pb-3 pt-0.5">
        {logo ? (
          <img src={logo} alt="" className="h-10 w-10 shrink-0 rounded-2xl object-cover" />
        ) : (
          <span className="bg-brand-gradient text-on-brand grid h-10 w-10 shrink-0 place-items-center rounded-2xl font-display text-xl italic">{name.slice(0, 1)}</span>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-white/45">Photographs by</p>
          <p className="truncate text-[15px] font-semibold leading-tight">{name}</p>
        </div>
        {children}
      </div>
    </header>
  );
}

/**
 * The event's cover. With couple names, the occasion becomes a small line above them ("Wedding reception");
 * without, the title is the headline.
 */
export function EventCover({
  title,
  coupleNames,
  date,
  venue,
  photos,
  children,
}: {
  title: string;
  coupleNames: string | null;
  date: string | null;
  venue: string | null;
  /** Photo count, or null to leave it out (e.g. before a selfie match on a private gallery). */
  photos: number | null;
  children?: React.ReactNode;
}) {
  const headline = coupleNames?.trim() || title;
  const occasion = coupleNames?.trim() && title.trim() && title.trim().toLowerCase() !== headline.toLowerCase() ? title.trim() : null;
  return (
    <section className="px-4 pb-5 pt-7 sm:px-2 sm:pt-10">
      {occasion ? (
        <p className="flex items-center gap-3 text-[11px] font-semibold uppercase tracking-[0.26em] text-[var(--gold,var(--brand))]">
          <span aria-hidden className="h-px w-7 bg-current opacity-70" />
          {occasion}
        </p>
      ) : null}
      <h1 className={cn("font-display text-[2.6rem] italic leading-[1.02] tracking-[-0.01em] [text-wrap:balance] sm:text-6xl", occasion && "mt-2.5")}>{headline}</h1>
      <ul className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-white/65">
        {date ? (
          <li className="flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5 text-white/40" aria-hidden />
            {formatDate(date)}
          </li>
        ) : null}
        {venue ? (
          <li className="flex min-w-0 items-center gap-1.5">
            <MapPin className="h-3.5 w-3.5 shrink-0 text-white/40" aria-hidden />
            <span className="[text-wrap:balance]">{venue}</span>
          </li>
        ) : null}
        {photos !== null ? (
          <li className="flex items-center gap-1.5">
            <Images className="h-3.5 w-3.5 text-white/40" aria-hidden />
            {photos.toLocaleString("en-IN")} photo{photos === 1 ? "" : "s"}
          </li>
        ) : null}
      </ul>
      {children ? <div className="mt-6">{children}</div> : null}
    </section>
  );
}
