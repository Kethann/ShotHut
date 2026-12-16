import { brandStyle, themeClass } from "@/lib/branding";
import type { BrandingConfig } from "@/lib/types";
import { BrandMark } from "@/components/brand-mark";
import { cn } from "@/lib/utils";

/** Pure presentational login layout. Used by /login and by the super-admin live preview. */
export function BrandedLoginView({
  branding,
  children,
  top,
  preview,
}: {
  branding: BrandingConfig;
  children: React.ReactNode;
  top?: React.ReactNode;
  /** compact framing for the customizer preview */
  preview?: boolean;
}) {
  const banner = branding.login_banner_url;
  return (
    <div
      className={cn(themeClass(branding.theme_preset), "app-bg text-white", preview ? "h-full overflow-y-auto" : "min-h-dvh")}
      style={brandStyle(branding)}
    >
      <div className={cn("mx-auto grid", preview ? "min-h-full" : "min-h-dvh", banner && !preview && "lg:grid-cols-2")}>
        {banner ? (
          <div className={cn("relative overflow-hidden", preview ? "h-44" : "h-56 lg:h-auto")}>
            <img src={banner} alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-[var(--color-ink-950)] via-[color-mix(in_srgb,var(--color-ink-950)_30%,transparent)] to-transparent lg:bg-gradient-to-r" />
          </div>
        ) : null}
        <div className={cn("mx-auto flex w-full max-w-md flex-col px-5 pb-8", banner ? "-mt-12 lg:mt-0 lg:justify-center" : "safe-top", "relative")}>
          {top}
          <div className={cn("flex items-center gap-3", banner ? "" : "mt-8")}>
            {branding.logo_url ? (
              <img src={branding.logo_url} alt="" className="h-14 w-14 rounded-2xl bg-white/10 object-cover" />
            ) : (
              <BrandMark className="h-14 w-14" />
            )}
            <div className="min-w-0">
              <p className="truncate text-xs font-semibold text-[var(--brand)]">{branding.portal_title}</p>
              <h1 className="text-2xl font-extrabold tracking-tight">{branding.login_heading}</h1>
            </div>
          </div>
          <p className="mt-3 text-sm text-white/60">{branding.login_subtext}</p>
          <div className="mt-7">{children}</div>
        </div>
      </div>
    </div>
  );
}
