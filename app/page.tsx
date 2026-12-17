import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Images, ScanLine, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { LiveDemo } from "@/components/home/live-demo";
import { RecentAlbums } from "@/components/recent-albums";
import { SiteFooter } from "@/components/site-footer";
import { ButtonLink } from "@/components/ui/button";
import { newEvening } from "@/lib/home-demo";

export const metadata: Metadata = {
  title: { absolute: "ShotHut: live galleries and AR albums for photo studios" },
  description: "Share event photos, help guests find their moments, and bring printed albums to life. Live galleries and AR albums under your studio's name.",
};
export const dynamic = "force-dynamic";


// The life of one event's photos, in order: this is a real sequence, so it reads as a timeline.
const MOMENTS = [
  { icon: Images, when: "On the night", title: "Share the moment", text: "One QR opens your live event gallery. Guests need no account." },
  { icon: Sparkles, when: "The morning after", title: "Find your people", text: "A selfie finds every photo a guest is in." },
  { icon: ScanLine, when: "Years later", title: "Bring prints to life", text: "Scan a printed album page to play the video behind it." },
];

export default function Home() {
  return (
    <div className="relative min-h-dvh overflow-x-clip safe-top">
      <header className="home-bar sticky top-0 z-30">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3.5 sm:px-8">
          <Link href="/" className="flex items-center gap-2.5" aria-label="ShotHut home">
            <BrandMark className="h-9 w-9" />
            <span className="font-display text-2xl leading-none">ShotHut</span>
          </Link>
          <nav aria-label="Main navigation" className="flex items-center gap-1 text-sm sm:gap-2">
            <a href="#features" className="hidden rounded-full px-3.5 py-2.5 text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white md:block">How it works</a>
            <Link href="/pricing" className="hidden rounded-full px-3.5 py-2.5 text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white sm:block">Pricing</Link>
            <Link href="/scan" className="rounded-full px-3.5 py-2.5 text-white/70 transition-colors hover:bg-white/[0.06] hover:text-white">Scan</Link>
            <Link href="/login" className="ml-1 rounded-full bg-white/[0.07] px-4 py-2.5 font-semibold ring-1 ring-inset ring-edge transition-colors hover:bg-white/[0.12]">Studio login</Link>
          </nav>
        </div>
      </header>

      <main>
        <section aria-labelledby="home-title" data-mood="plum" className="relative mx-auto grid max-w-6xl items-center gap-12 px-5 pb-14 pt-8 sm:px-8 md:min-h-[620px] md:grid-cols-[1.1fr_1fr] md:gap-12 md:pb-24 md:pt-16">
          <div className="ink-pool">
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.22em] text-[var(--gold)]">For the studios behind the moments</p>
            <h1 id="home-title" className="hero-title font-display">
              <span className="block">Beautiful moments.</span>
              <span className="block italic text-[var(--gold)]">Made to be shared.</span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-white/70 sm:text-lg">
              Live photo galleries and printed albums that play video, under your studio&rsquo;s name.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/pricing" size="lg">Explore plans <ArrowRight className="h-4 w-4" aria-hidden /></ButtonLink>
              <ButtonLink href="/scan" size="lg" variant="glass"><ScanLine className="h-4 w-4" aria-hidden /> Scan</ButtonLink>
            </div>
          </div>
          <div className="relative pb-6 sm:px-4">
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(154,72,200,0.16),transparent_70%)]" />
            <LiveDemo first={newEvening()} />
          </div>
        </section>

        <section id="features" aria-labelledby="moments-title" data-mood="night" className="scroll-mt-20 border-t border-edge">
          <div className="mx-auto max-w-6xl px-5 pb-12 pt-10 sm:px-8 md:py-20">
            <h2 id="moments-title" className="max-w-lg font-display text-3xl leading-tight sm:text-4xl">From the first photo to the printed album.</h2>
            <ol className="moments mt-8 grid gap-9 md:mt-14 md:grid-cols-3 md:gap-10">
              {MOMENTS.map(({ icon: Icon, when, title, text }) => (
                <li key={title} className="moment relative pl-9 md:pl-0 md:pt-11">
                  <span aria-hidden className="moment-dot" />
                  <p className="flex items-center gap-2 text-sm font-medium text-[var(--gold)]"><Icon className="h-4 w-4" aria-hidden />{when}</p>
                  <h3 className="mt-2.5 font-display text-2xl leading-tight">{title}</h3>
                  <p className="mt-2 max-w-xs text-sm leading-relaxed text-white/65">{text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section aria-labelledby="studio-heading" data-mood="wine" className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-12 sm:px-8 md:flex-row md:items-center md:py-16">
          <div><p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold)]">Your work. Your identity.</p><h2 id="studio-heading" className="font-display text-3xl sm:text-4xl">Make every gallery feel like your studio.</h2></div>
          <Link href="/pricing" className="inline-flex shrink-0 items-center gap-3 rounded-full border border-edge px-5 py-3 text-sm font-semibold hover:bg-white/5">Find your plan <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </section>
        <div className="mx-auto max-w-6xl px-5 sm:px-8"><RecentAlbums /></div>
      </main>

      <SiteFooter />
    </div>
  );
}
