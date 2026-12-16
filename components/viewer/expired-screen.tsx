import Link from "next/link";
import { Clock3, MessageCircle } from "lucide-react";
import { brandStyle, themeClass } from "@/lib/branding";
import { cn, formatDate, normaliseWhatsapp } from "@/lib/utils";
import type { ViewerManifest } from "@/lib/types";

/** White-labelled "album expired" screen, shown before any camera starts. */
export function ExpiredScreen({ manifest }: { manifest: ViewerManifest }) {
  const { project, brand } = manifest;
  const text = encodeURIComponent(`Hi ${brand.name}, I'd like to renew my AR album "${project.title}".`);
  const wa = brand.whatsapp_number ? `https://wa.me/${normaliseWhatsapp(brand.whatsapp_number)}?text=${text}` : null;
  return (
    <div className={cn(themeClass(brand.theme_preset), "app-bg flex min-h-dvh flex-col items-center justify-center px-6 text-center text-white")} style={brandStyle(brand)}>
      {brand.logo_url ? (
        <img src={brand.logo_url} alt="" className="h-20 w-20 rounded-3xl object-cover" />
      ) : (
        <div className="bg-brand-gradient text-on-brand grid h-20 w-20 place-items-center rounded-3xl text-3xl font-extrabold">{brand.name.slice(0, 1)}</div>
      )}
      <p className="mt-4 text-sm font-semibold text-white/60">{brand.name}</p>
      <h1 className="mt-1 text-3xl font-extrabold tracking-tight">{project.title}</h1>
      <div className="glass mt-6 inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold">
        <Clock3 className="h-4 w-4 text-[var(--brand)]" /> Expired on {project.expires_at ? formatDate(project.expires_at) : "—"}
      </div>
      <p className="mt-5 max-w-xs text-[15px] text-white/60">
        This album has paused. Your memories are safe — the studio can switch them back on in moments.
      </p>
      <div className="mt-8 w-full max-w-sm space-y-3">
        {wa ? (
          <a href={wa} target="_blank" rel="noopener" className="bg-brand-gradient text-on-brand flex h-14 items-center justify-center gap-2 rounded-2xl px-6 text-base font-semibold">
            <MessageCircle className="h-5 w-5" /> Contact {brand.name} on WhatsApp to renew
          </a>
        ) : null}
        <Link href="/" className="glass flex h-12 items-center justify-center rounded-2xl text-[15px] font-semibold">Back to home</Link>
      </div>
    </div>
  );
}
