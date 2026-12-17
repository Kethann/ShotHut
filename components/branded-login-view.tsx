import { brandStyle, SHOTHUT_STYLE, SHOTHUT_THEME, themeClass } from "@/lib/branding";
import type { BrandingConfig } from "@/lib/types";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "@/lib/utils";

/** Pure presentational login layout. Used by /login and by the super-admin live preview. */
export function BrandedLoginView({
  branding,
  children,
  top,
  preview,
  platform,
}: {
  branding: BrandingConfig;
  children: React.ReactNode;
  top?: React.ReactNode;
  /** compact framing for the customizer preview */
  preview?: boolean;
  /** ShotHut's own sign-in page: the platform's plum silk instead of a studio's look */
  platform?: boolean;
}) {
  const banner = branding.login_banner_url;
  return (
    <div
      className={cn(
        platform ? cn(SHOTHUT_THEME, "app-bg") : cn(themeClass(branding.theme_preset), "bg-ink-950 bg-[radial-gradient(ellipse_at_top,color-mix(in_srgb,var(--brand)_12%,transparent),transparent_65%)]"),
        "text-white",
        preview ? "h-full overflow-y-auto" : "min-h-dvh",
      )}
      style={platform ? SHOTHUT_STYLE : brandStyle(branding)}
    >
      <div className={cn("mx-auto grid", preview ? "min-h-full" : "min-h-dvh", banner && "grid-rows-[auto_1fr]", banner && !preview && "lg:grid-cols-2 lg:grid-rows-1")}>
        {banner ? (
          <div className={cn("relative overflow-hidden", preview ? "h-44" : "h-56 lg:h-auto")}>
            <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--color-ink-950)] via-[color-mix(in_srgb,var(--color-ink-950)_30%,transparent)] to-transparent lg:bg-gradient-to-r" />
          </div>
        ) : null}
        <div className={cn("relative mx-auto flex w-full min-w-0 max-w-[500px] flex-col px-4 sm:px-6", preview ? "py-6" : "my-auto pt-[max(2rem,env(safe-area-inset-top))] pb-[max(2.5rem,env(safe-area-inset-bottom))]", banner && !preview && "-mt-12 lg:my-auto")}>
          {top ? <div className="mb-5 flex items-center">{top}</div> : null}
          <div className="rounded-[28px] border border-white/10 bg-ink-900/90 p-6 shadow-[0_24px_80px_-32px_rgba(0,0,0,0.55)] sm:p-9">
          <div className="flex min-w-0 items-center gap-3">
            {branding.logo_url ? (
              <img src={branding.logo_url} alt="" className="h-11 w-11 shrink-0 rounded-xl bg-white/10 object-cover" />
            ) : (
              <BrandMark className="h-11 w-11" />
            )}
            <p className="min-w-0 break-words text-base font-semibold leading-snug tracking-tight">{branding.portal_title}</p>
          </div>
          <h1 className="mt-8 break-words font-display text-[2.5rem] leading-[1.1] tracking-tight">{branding.login_heading}</h1>
          <p className="mt-3 text-sm leading-relaxed text-white/60">{branding.login_subtext}</p>
          <div className="mt-8 min-w-0">{children}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
