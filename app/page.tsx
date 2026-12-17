import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Images, ScanLine, Sparkles } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { LegalFooter } from "@/components/legal/legal-links";
import { RecentAlbums } from "@/components/recent-albums";
import { ButtonLink } from "@/components/ui/button";
import { IS_LOCAL } from "@/lib/config";
import { one } from "@/lib/db";

export const metadata: Metadata = {
  title: { absolute: "ShotHut: live galleries and AR albums for photo studios" },
  description: "Share event photos, help guests find their moments, and bring printed albums to life. Live galleries and AR albums under your studio's name.",
};
export const dynamic = "force-dynamic";

async function sampleProjectId(): Promise<string | null> {
  const fromEnv = process.env.NEXT_PUBLIC_SAMPLE_PROJECT_ID;
  if (fromEnv) return fromEnv;
  if (!IS_LOCAL) return null;
  const row = await one<{ id: string }>("select id from public.projects where status = 'published' order by updated_at desc limit 1").catch(() => null);
  return row?.id ?? null;
}

// The photos a guest's selfie finds in the preview: the badge only appears once they are found, and counts them.
const FRAMES = [
  { t: "7:42 pm", tone: "f1", you: true }, { t: "7:44 pm", tone: "f2", you: false },
  { t: "7:51 pm", tone: "f3", you: false }, { t: "8:03 pm", tone: "f4", you: true },
  { t: "8:17 pm", tone: "f5", you: false }, { t: "8:20 pm", tone: "f6", you: true },
] as const;
const FOUND = FRAMES.filter((f) => f.you).length;

const FEATURES = [
  { icon: Images, title: "Share the moment", text: "One QR opens your live event gallery. No guest account needed." },
  { icon: Sparkles, title: "Find your people", text: "A selfie helps guests find the photos they are in." },
  { icon: ScanLine, title: "Bring prints to life", text: "Scan a printed album to play the videos behind its moments." },
];

export default async function Home() {
  const sample = await sampleProjectId();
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
        <section aria-labelledby="home-title" className="relative mx-auto grid max-w-6xl items-center gap-14 px-5 pb-20 pt-10 sm:px-8 md:min-h-[620px] md:grid-cols-[1.1fr_1fr] md:gap-12 md:pb-24 md:pt-16">
          <div>
            <p className="mb-6 text-xs font-semibold uppercase tracking-[0.22em] text-[var(--gold)]">For the studios behind the moments</p>
            <h1 id="home-title" className="max-w-xl font-display text-[clamp(3.2rem,6.5vw,5.25rem)] leading-[1.02] tracking-[-0.035em]">
              Beautiful moments.<br /><span className="text-[var(--gold)]">Made to be shared.</span>
            </h1>
            <p className="mt-6 max-w-md text-base leading-relaxed text-white/70 sm:text-lg">
              Live photo galleries and printed albums that play video, under your studio&rsquo;s name.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <ButtonLink href="/pricing" size="lg">Explore plans <ArrowRight className="h-4 w-4" aria-hidden /></ButtonLink>
              <ButtonLink href="/scan" size="lg" variant="glass"><ScanLine className="h-4 w-4" aria-hidden /> Scan</ButtonLink>
            </div>
            {sample && <Link href={`/v/${sample}`} className="mt-5 inline-flex items-center gap-2 py-2 text-sm text-white/70 underline-offset-4 hover:text-white hover:underline">Try a sample album <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>}
          </div>
          <div className="relative pb-6 sm:px-4">
            <div aria-hidden className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(ellipse_at_center,rgba(154,72,200,0.16),transparent_70%)]" />
            <ContactSheet />
          </div>
        </section>

        <section id="features" aria-label="What you can do with ShotHut" className="scroll-mt-20 border-y border-edge bg-black/15">
          <div className="mx-auto grid max-w-6xl gap-8 px-5 py-10 sm:px-8 md:grid-cols-3 md:gap-10 md:py-12">
            {FEATURES.map(({ icon: Icon, title, text }) => (
              <article key={title} className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-white/5 text-[var(--gold)]"><Icon className="h-5 w-5" aria-hidden /></span>
                <div><h2 className="font-display text-2xl leading-tight">{title}</h2><p className="mt-2 max-w-xs text-sm leading-relaxed text-white/65">{text}</p></div>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="studio-heading" className="mx-auto flex max-w-6xl flex-col items-start justify-between gap-6 px-5 py-12 sm:px-8 md:flex-row md:items-center md:py-16">
          <div><p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--gold)]">Your work. Your identity.</p><h2 id="studio-heading" className="font-display text-3xl sm:text-4xl">Make every gallery feel like your studio.</h2></div>
          <Link href="/pricing" className="inline-flex shrink-0 items-center gap-3 rounded-full border border-edge px-5 py-3 text-sm font-semibold hover:bg-white/5">Find your plan <ArrowRight className="h-4 w-4" aria-hidden /></Link>
        </section>
        <div className="mx-auto max-w-6xl px-5 sm:px-8"><RecentAlbums /></div>
      </main>

      <footer className="mt-8 border-t border-edge">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-5 py-8 sm:px-8 md:flex-row md:justify-between">
          <Link href="/" className="flex items-center gap-2.5" aria-label="ShotHut home"><BrandMark className="h-7 w-7" /><span className="font-display text-xl">ShotHut</span></Link>
          <LegalFooter />
        </div>
      </footer>
    </div>
  );
}

function ContactSheet() {
  return (
    <div className="relative mx-auto w-full max-w-[440px]" aria-hidden>
      <div className="contact-sheet surface rounded-[30px] p-4 pb-10">
        <div className="mb-3 flex items-center justify-between px-1">
          <div>
            <p className="font-display text-xl leading-none">Ananya &amp; Rohan</p>
            <p className="mt-1 text-xs text-white/50">Sangeet night, Udaipur</p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--brand)] px-2.5 py-1 text-[11px] font-semibold text-white">
            <span className="live-pip h-1.5 w-1.5 rounded-full bg-white" /> Live
          </span>
        </div>
        <div className="relative grid grid-cols-3 gap-2">
          <span className="sheet-scan" />
          {FRAMES.map((f, i) => (
            <figure key={f.t} className="sheet-frame" data-you={f.you || undefined} style={{ ["--i" as string]: i }}>
              <div className={`sheet-photo ${f.tone}`} />
              <figcaption className="mt-1 text-[10px] tabular-nums text-white/45">{f.t}</figcaption>
            </figure>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-white/[0.05] px-3.5 py-2.5 text-xs ring-1 ring-inset ring-edge">
          <span className="text-white/60">Guest selfie</span>
          <span className="sheet-status grid font-semibold tabular-nums text-[var(--gold)]">
            <span className="sheet-looking">Looking for you&hellip;</span>
            <span className="sheet-found">{FOUND} found</span>
          </span>
        </div>
      </div>
      <div className="sheet-toast absolute -bottom-6 -left-3 flex items-center gap-2.5 rounded-2xl bg-[#fff8ec] px-3.5 py-2.5 text-[#2a0a0c] shadow-[0_18px_40px_-12px_rgb(0_0_0/0.6)] sm:-left-8">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--brand)] text-xs font-bold text-white">{FOUND}</span>
        <span className="text-[13px] leading-tight">
          <b className="block font-semibold">Photos of you</b>
          found from one selfie
        </span>
      </div>
    </div>
  );
}
