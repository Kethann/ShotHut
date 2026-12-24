import { Globe, Instagram, MessageCircle } from "lucide-react";
import { brandStyle, themeClass } from "@/shared/branding";
import { MadeWithShotHut } from "@/frontend/components/gallery/made-with";
import type { EventStudio } from "@/backend/storage/photo-download";
import { platformHome } from "@/backend/events/public-url";
import { cn, normaliseWhatsapp } from "@/shared/utils";

function host(url: string) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Studio-branded page shell for QR download pages: logo + name + website on top, contact at the bottom. */
export function StudioFrame({ studio, children }: { studio: EventStudio; children: React.ReactNode }) {
  const b = studio.branding;
  const website = studio.website_url;
  const wa = studio.whatsapp_number
    ? `https://wa.me/${normaliseWhatsapp(studio.whatsapp_number)}?text=${encodeURIComponent(`Hi ${studio.studio_name}! I saw your photos at ${studio.couple_names || studio.event_title}`)}`
    : null;
  return (
    <div className={cn(themeClass(b.theme_preset), "app-bg min-h-dvh text-white")} style={brandStyle(b)}>
      <header className="glass-strong sticky top-0 z-30 border-x-0 border-t-0 safe-top">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-4 pb-3">
          {b.logo_url ? (
            <img src={b.logo_url} alt="" className="h-11 w-11 shrink-0 rounded-2xl object-cover" />
          ) : (
            <div className="bg-brand-gradient text-on-brand grid h-11 w-11 shrink-0 place-items-center rounded-2xl text-lg font-extrabold">{studio.studio_name.slice(0, 1)}</div>
          )}
          <div className="min-w-0 flex-1">
            <p className="truncate font-bold leading-tight">{studio.studio_name}</p>
            {website ? <p className="truncate text-xs text-white/55">{host(website)}</p> : null}
          </div>
          {website ? (
            <a href={website} target="_blank" rel="noopener" className="glass flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-semibold">
              <Globe className="h-4 w-4" /> Website
            </a>
          ) : null}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-3 pb-10 pt-4 sm:px-4">{children}</main>
      <footer className="mx-auto max-w-5xl px-3 pb-10 sm:px-4">
        <div className="glass rounded-3xl p-5 text-center">
          <p className="text-xs font-semibold text-white/50">Photography by</p>
          <p className="mt-1 text-xl font-extrabold">{studio.studio_name}</p>
          <div className="mx-auto mt-4 grid max-w-sm gap-2">
            {website ? (
              <a href={website} target="_blank" rel="noopener" className="bg-brand-gradient text-on-brand flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
                <Globe className="h-4 w-4" /> Visit {host(website)}
              </a>
            ) : null}
            {wa ? (
              <a href={wa} target="_blank" rel="noopener" className={cn("flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold", website ? "glass" : "bg-brand-gradient text-on-brand")}>
                <MessageCircle className="h-4 w-4" /> WhatsApp {studio.studio_name}
              </a>
            ) : null}
            {studio.instagram_handle ? (
              <a href={`https://instagram.com/${studio.instagram_handle.replace(/^@/, "")}`} target="_blank" rel="noopener" className="glass flex h-12 items-center justify-center gap-2 rounded-2xl font-semibold">
                <Instagram className="h-4 w-4" /> @{studio.instagram_handle.replace(/^@/, "")}
              </a>
            ) : null}
          </div>
        </div>
        <MadeWithShotHut href={studio.white_label ? null : platformHome()} />
      </footer>
    </div>
  );
}

export function UnavailablePage({ studio, text }: { studio: EventStudio; text: string }) {
  return (
    <StudioFrame studio={studio}>
      <div className="glass mt-10 rounded-3xl px-6 py-14 text-center">
        <p className="text-lg font-bold">{studio.couple_names || studio.event_title}</p>
        <p className="mx-auto mt-2 max-w-xs text-sm text-white/60">{text}</p>
      </div>
    </StudioFrame>
  );
}
