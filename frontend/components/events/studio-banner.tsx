import Link from "next/link";
import { cn } from "@/shared/utils";

/**
 * The studio's banner over its Live events page: its own picture (or ShotHut's red drape by default),
 * with the studio logo and name on the lower left and its plan on the lower right (opens the wallet,
 * where plan details and upgrades live). The picture is changed in Settings.
 */
export function StudioBanner({
  name,
  logoUrl,
  bannerUrl,
  planLabel,
  className,
}: {
  name: string;
  logoUrl: string | null;
  bannerUrl: string | null;
  planLabel: string;
  className?: string;
}) {
  return (
    <section
      aria-label={`${name} banner`}
      className={cn(
        "relative flex h-28 items-end overflow-hidden rounded-[24px] border border-edge sm:h-36",
        !bannerUrl && "banner-drape",
        className,
      )}
    >
      {bannerUrl ? <img src={bannerUrl} alt="" className="absolute inset-0 h-full w-full object-cover" /> : null}
      {/* Shade under the name so it reads on any picture. */}
      <div aria-hidden className="absolute inset-0 bg-[linear-gradient(90deg,rgb(0_0_0/0.62),rgb(0_0_0/0.18)_55%,transparent),linear-gradient(0deg,rgb(0_0_0/0.55),transparent_60%)]" />

      <div className="relative flex min-w-0 items-center gap-3.5 p-4 sm:max-w-[58%] sm:gap-4 sm:p-5">
        {logoUrl ? (
          <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 rounded-xl bg-[var(--color-white)] object-cover ring-1 ring-edge sm:h-14 sm:w-14" />
        ) : (
          <span aria-hidden className="font-display grid h-12 w-12 shrink-0 place-items-center rounded-xl bg-[var(--color-white)] text-[26px] leading-none text-[var(--color-ink-950)] ring-1 ring-edge sm:h-14 sm:w-14 sm:text-[30px]">
            {(name.trim()[0] ?? "S").toUpperCase()}
          </span>
        )}
        <h2 className="font-display line-clamp-2 min-w-0 text-[24px] leading-[1.05] text-white drop-shadow-[0_2px_12px_rgb(0_0_0/0.5)] sm:text-[34px]">{name}</h2>
      </div>

      {/* Phones: top right (the name needs the width at the bottom). Larger screens: lower right. */}
      <Link
        href="/studio/wallet"
        className="hit absolute right-3 top-3 max-w-[55%] rounded-xl bg-black/50 px-3 py-1.5 text-right ring-1 ring-edge backdrop-blur-md transition hover:bg-black/65 sm:bottom-4 sm:right-4 sm:top-auto sm:max-w-[40%] sm:rounded-2xl sm:px-4 sm:py-2.5"
      >
        <span className="block truncate text-xs font-semibold text-white sm:text-sm">{planLabel}</span>
        <span className="hidden text-[11px] text-[var(--gold)] sm:block">View plan and upgrade</span>
      </Link>
    </section>
  );
}
