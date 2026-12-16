import type { Metadata } from "next";
import Link from "next/link";
import { Camera, Check, ScanLine, UserRound } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { LegalFooter } from "@/components/legal/legal-links";
import { RecentAlbums } from "@/components/recent-albums";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { BRANDS } from "@/lib/camera/catalog";
import { CURRENT_PLANS, formatInr } from "@/lib/billing";
import { IS_LOCAL } from "@/lib/config";
import { one } from "@/lib/db";
import { syncPlanCatalog } from "@/lib/plans";

export const metadata: Metadata = {
  title: { absolute: "ShotHut: live wedding galleries and AR albums for photo studios" },
  description:
    "Photos go from your camera to every guest's phone while the event is on. Guests find themselves with a selfie, and printed albums play their videos when scanned. All under your studio's name.",
};
// Plan prices are set by the platform admin, so render on request.
export const dynamic = "force-dynamic";

async function sampleProjectId(): Promise<string | null> {
  const fromEnv = process.env.NEXT_PUBLIC_SAMPLE_PROJECT_ID;
  if (fromEnv) return fromEnv;
  if (!IS_LOCAL) return null;
  // Local mode: use the newest published album as the sample.
  const row = await one<{ id: string }>("select id from public.projects where status = 'published' order by updated_at desc limit 1").catch(() => null);
  return row?.id ?? null;
}

/** The hero's contact sheet: one evening's frames arriving on guests' phones. Times read as a real night. */
const FRAMES = [
  { t: "7:42 pm", tone: "f1" },
  { t: "7:44 pm", tone: "f2" },
  { t: "7:51 pm", tone: "f3" },
  { t: "8:03 pm", tone: "f4" },
  { t: "8:17 pm", tone: "f5" },
  { t: "8:20 pm", tone: "f6" },
] as const;

/** Features, told in the order a studio meets them on a wedding day. */
const EVENING = [
  {
    when: "Before guests arrive",
    title: "Pair your camera",
    body: "Your camera sends to ShotHut on its own, over its built-in FTP. No FTP? Your phone carries the photos across instead. Up to ten cameras on one event.",
  },
  {
    when: "During the ceremony",
    title: "Guests watch it arrive",
    body: "A QR at the venue opens the event gallery. Each photo lands on every phone seconds after the shutter, with no app and no sign-up.",
  },
  {
    when: "At the reception",
    title: "Find me with a selfie",
    body: "A guest takes one selfie and sees only the photos they are in. Couples, family and friends are grouped for you, so nobody scrolls through two thousand frames.",
  },
  {
    when: "The morning after",
    title: "AI Sort does the first cull",
    body: "Blurry frames, near-duplicates and closed eyes are set aside. Portraits, couple shots and groups are sorted into chapters you can publish as they are.",
  },
  {
    when: "When the album is printed",
    title: "The prints play",
    body: "Guests scan the album's QR, point the phone at a printed photo, and the video from that moment plays on the page. Every scan is counted for you.",
  },
] as const;

const UNDER_YOUR_NAME = [
  "Your logo and colours on every gallery, login and album",
  "Your own domain, like photos.yourstudio.in, on Professional and Signature",
  "Watermarked downloads, and a record of who downloaded what",
  "Logins for up to 25 people on your team",
];

export default async function Home() {
  const [sample] = await Promise.all([sampleProjectId(), syncPlanCatalog()]);
  const popular = "professional_12m";

  return (
    <div className="relative min-h-dvh overflow-x-clip safe-top">
      <header className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-5 py-3 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5" aria-label="ShotHut home">
          <BrandMark className="h-9 w-9" />
          <span className="font-display text-2xl leading-none">ShotHut</span>
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <a href="#evening" className="hidden h-10 items-center rounded-full px-3.5 text-white/70 hover:text-white md:flex">
            What it does
          </a>
          <Link href="/pricing" className="hidden h-10 items-center rounded-full px-3.5 text-white/70 hover:text-white md:flex">
            Pricing
          </Link>
          <Link href="/scan" className="hidden h-10 items-center gap-1.5 rounded-full px-3.5 text-white/70 hover:text-white sm:flex">
            <ScanLine className="h-4 w-4" /> Scan an album
          </Link>
          <Link href="/login" className="flex h-10 items-center gap-1.5 rounded-full bg-white/[0.07] px-4 font-semibold ring-1 ring-inset ring-edge hover:bg-white/[0.12]">
            <UserRound className="h-4 w-4" /> Studio login
          </Link>
        </nav>
      </header>

      {/* Hero */}
      <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 pb-16 pt-10 sm:px-8 md:grid-cols-[1.05fr_1fr] md:pt-16 lg:gap-16">
        <div>
          <h1 className="font-display text-[clamp(2.75rem,6.4vw,4.75rem)] leading-[0.98] tracking-[-0.01em]">
            The wedding reaches every guest before the last dance.
          </h1>
          <p className="mt-6 max-w-[34rem] text-[17px] leading-relaxed text-white/70">
            ShotHut is for photo studios. Your camera sends photos to every guest&rsquo;s phone while the event is on, and your printed album plays its videos when it&rsquo;s scanned. All of it carries your studio&rsquo;s name, not ours.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/pricing" size="lg">
              See plans and prices
            </ButtonLink>
            <ButtonLink href="/login" size="lg" variant="glass">
              Studio login
            </ButtonLink>
          </div>
          <div className="mt-8 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-white/60">
            <span>Here for your photos?</span>
            <Link href="/scan" className="inline-flex items-center gap-1.5 font-semibold text-[var(--gold)] underline-offset-4 hover:underline">
              <ScanLine className="h-4 w-4" /> Scan your album&rsquo;s QR
            </Link>
            {sample ? (
              <Link href={`/v/${sample}`} className="font-semibold text-white/80 underline-offset-4 hover:underline">
                Try a sample album
              </Link>
            ) : null}
          </div>
          <div className="mt-6">
            <RecentAlbums />
          </div>
        </div>

        <ContactSheet />
      </section>

      {/* One evening: the features in the order a studio uses them */}
      <section id="evening" className="scroll-mt-20 border-y border-edge bg-black/25">
        <div className="mx-auto max-w-6xl px-5 py-16 sm:px-8 md:py-24">
          <h2 className="max-w-2xl font-display text-[clamp(2rem,4.2vw,3.25rem)] leading-[1.05]">One wedding day, from the first frame to the printed album.</h2>
          <ol className="mt-12 grid gap-px overflow-hidden rounded-[22px] bg-[color-mix(in_srgb,var(--gold)_22%,transparent)] md:grid-cols-5">
            {EVENING.map((e) => (
              <li key={e.title} className="flex flex-col gap-3 bg-[#1a0507] p-6">
                <p className="text-[13px] font-semibold text-[var(--gold)]">{e.when}</p>
                <h3 className="font-display text-[26px] leading-[1.1]">{e.title}</h3>
                <p className="text-[14.5px] leading-relaxed text-white/65">{e.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Works with */}
      <section className="mx-auto max-w-6xl px-5 py-16 sm:px-8 md:py-20">
        <div className="grid items-end gap-8 md:grid-cols-[1fr_1.3fr]">
          <div>
            <h2 className="font-display text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05]">Works with the camera already in your bag.</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/65">
              Step-by-step pairing for {BRANDS.filter((b) => b !== "Other").length} brands and dozens of bodies. Anything else connects through a phone, so no camera is left out.
            </p>
          </div>
          <ul className="flex flex-wrap gap-x-9 gap-y-4 md:justify-end" aria-label="Camera brands with guided pairing">
            {BRANDS.filter((b) => b !== "Other").map((b) => (
              <li key={b} className="font-display text-[clamp(1.6rem,3vw,2.25rem)] leading-none text-white/85">
                {b}
              </li>
            ))}
            <li className="flex items-center gap-2 self-center text-sm text-white/55">
              <Camera className="h-4 w-4" /> and any other camera, by phone
            </li>
          </ul>
        </div>
        <p className="mt-10 border-t border-edge pt-5 text-sm text-white/50">
          Payments through Razorpay. Photos stored on Cloudflare R2.
        </p>
      </section>

      {/* Under your name */}
      <section className="mx-auto max-w-6xl px-5 pb-16 sm:px-8 md:pb-24">
        <div className="surface grid gap-10 rounded-[28px] p-7 md:grid-cols-[1fr_1fr] md:p-12">
          <div>
            <h2 className="font-display text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05]">Guests see your studio. ShotHut stays out of the frame.</h2>
            <p className="mt-4 max-w-md text-[15px] leading-relaxed text-white/65">
              Every gallery, QR page and album opens under your name, so each wedding you shoot sends new clients back to you.
            </p>
          </div>
          <ul className="grid content-center gap-4">
            {UNDER_YOUR_NAME.map((t) => (
              <li key={t} className="flex gap-3 text-[15px] leading-snug text-white/85">
                <Check className="mt-0.5 h-5 w-5 shrink-0 text-[var(--gold)]" aria-hidden />
                {t}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* Plans */}
      <section className="mx-auto max-w-6xl px-5 pb-20 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-display text-[clamp(1.9rem,3.6vw,2.75rem)] leading-[1.05]">Every feature in every plan.</h2>
          <Link href="/pricing" className="text-sm font-semibold text-[var(--gold)] underline-offset-4 hover:underline">
            Compare plans in full
          </Link>
        </div>
        <p className="mt-3 max-w-xl text-[15px] text-white/60">Plans differ in storage, cameras per event and AR albums. Pay once for the year, with no automatic charges.</p>
        <div className="mt-8 grid gap-4 md:grid-cols-3">
          {CURRENT_PLANS.map((s) => (
            <Link
              key={s.id}
              href="/pricing"
              className={`surface group relative flex flex-col gap-4 rounded-[22px] p-6 transition-transform hover:-translate-y-0.5 ${s.id === popular ? "ring-1 ring-[var(--gold)]" : ""}`}
            >
              {s.id === popular ? (
                <Badge tone="gold" className="absolute -top-3 left-6">
                  Most popular
                </Badge>
              ) : null}
              <div>
                <p className="font-display text-3xl leading-none">{s.label}</p>
                <p className="mt-2 text-sm text-white/55">{s.bestFor}</p>
              </div>
              <p className="text-3xl font-extrabold tabular-nums">
                {formatInr(s.priceInr)}
                <span className="ml-1 text-sm font-medium text-white/45">a year</span>
              </p>
              <dl className="mt-auto grid grid-cols-3 gap-2 border-t border-edge pt-4 text-sm">
                <PlanFact label="Storage" value={`${s.baseGb.toLocaleString("en-IN")} GB`} />
                <PlanFact label="Cameras" value={String(s.cameras)} />
                <PlanFact label="AR albums" value={s.arAlbumsPerYear === null ? "Unlimited" : String(s.arAlbumsPerYear)} />
              </dl>
            </Link>
          ))}
        </div>
      </section>

      <footer className="border-t border-edge">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-6 px-5 py-10 sm:px-8 md:flex-row md:justify-between">
          <div className="flex items-center gap-2.5">
            <BrandMark className="h-8 w-8" />
            <span className="font-display text-xl">ShotHut</span>
          </div>
          <LegalFooter />
        </div>
      </footer>
    </div>
  );
}

function PlanFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col-reverse justify-end">
      <dt className="text-xs text-white/50">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

/**
 * The hero picture: a guest's phone filling with the evening's frames, beside the camera's counter.
 * Pure CSS, no stock photos. Frames arrive once on load; still for people who prefer reduced motion.
 */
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
        <div className="grid grid-cols-3 gap-2">
          {FRAMES.map((f, i) => (
            <figure key={f.t} className="sheet-frame" style={{ ["--i" as string]: i }}>
              <div className={`sheet-photo ${f.tone}`} />
              <figcaption className="mt-1 text-[10px] tabular-nums text-white/45">{f.t}</figcaption>
            </figure>
          ))}
        </div>
        <div className="mt-3 flex items-center justify-between rounded-2xl bg-white/[0.05] px-3.5 py-2.5 text-xs ring-1 ring-inset ring-edge">
          <span className="text-white/60">From 3 cameras</span>
          <span className="font-semibold tabular-nums text-[var(--gold)]">1,284 photos, 312 guests</span>
        </div>
      </div>
      <div className="sheet-toast absolute -bottom-6 -left-3 flex items-center gap-2.5 rounded-2xl bg-[#fff8ec] px-3.5 py-2.5 text-[#2a0a0c] shadow-[0_18px_40px_-12px_rgb(0_0_0/0.6)] sm:-left-8">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[var(--brand)] text-xs font-bold text-white">12</span>
        <span className="text-[13px] leading-tight">
          <b className="block font-semibold">Photos of you</b>
          found from one selfie
        </span>
      </div>
    </div>
  );
}
