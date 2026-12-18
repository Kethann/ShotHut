import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, ChevronLeft, ChevronRight, Play, ScanLine } from "lucide-react";
import { BrandMark } from "@/components/brand-mark";
import { LiveDemo } from "@/components/home/live-demo";
import { OccasionWall } from "@/components/home/occasion-wall";
import { RecentAlbums } from "@/components/recent-albums";
import { SiteFooter } from "@/components/site-footer";
import { ButtonLink } from "@/components/ui/button";
import { newEvening, paint } from "@/lib/home-demo";

export const metadata: Metadata = {
  title: { absolute: "ShotHut: live galleries and AR albums for photo studios" },
  description: "Share event photos, help guests find their moments, and bring printed albums to life. Live galleries and AR albums under your studio's name.",
};
export const dynamic = "force-dynamic";

/** What a studio gets, read down the hero's left edge like the specification of a lens. */
const FACTS = [
  { big: "Live", small: "Photos reach guests during the event" },
  { big: "No app", small: "Guests join from one QR code" },
  { big: "Your brand", small: "Your studio's name on every gallery" },
  { big: "AR albums", small: "Printed pages that play video" },
];

// The life of one event's photos, in order: this is a real sequence, so it is numbered.
const MOMENTS = [
  { when: "On the night", title: "Share the moment", text: "One QR opens your live event gallery. Guests need no account." },
  { when: "The morning after", title: "Find your people", text: "A selfie finds every photo a guest is in, and sorts them to the top." },
  { when: "Years later", title: "Bring prints to life", text: "Scan a printed album page to play the video behind it." },
];

/**
 * The collage's prints: [column, row, columns spanned, rows spanned] on a 4 × 4 grid that is laid at an angle. The
 * first is the guest's own photo, lifted out of the sheet in the middle.
 */
const TILES = [
  [2, 2, 2, 2], [1, 1, 1, 1], [2, 1, 2, 1], [4, 1, 1, 2], [1, 2, 1, 2], [4, 3, 1, 2], [1, 4, 2, 1], [3, 4, 1, 1],
] as const;

export default function Home() {
  const tiles = TILES.map(() => paint());

  return (
    <div className="relative min-h-dvh overflow-x-clip safe-top">
      <header className="home-bar sticky top-0 z-30">
        <div className="mx-auto grid max-w-[1240px] grid-cols-[1fr_auto] items-center gap-3 px-5 py-3 sm:px-8 md:grid-cols-[1fr_auto_1fr]">
          <Link href="/" className="flex items-center gap-2.5 justify-self-start" aria-label="ShotHut home">
            <BrandMark className="h-9 w-9" />
            <span className="font-display text-2xl leading-none">ShotHut</span>
          </Link>
          <nav aria-label="Main navigation" className="nav-pill hidden md:flex">
            <a href="#features">How it works</a>
            <a href="#occasions">Occasions</a>
            <Link href="/pricing">Pricing</Link>
            <Link href="/scan">Scan</Link>
          </nav>
          <div className="flex items-center gap-1.5 justify-self-end">
            <Link href="/scan" aria-label="Scan an album" className="grid h-10 w-10 place-items-center rounded-full text-white/75 transition-colors hover:bg-white/[0.07] hover:text-white md:hidden"><ScanLine className="h-[18px] w-[18px]" aria-hidden /></Link>
            <Link href="/login" className="inline-flex items-center gap-1.5 rounded-full bg-[#fbf3e6] px-4 py-2.5 text-sm font-semibold text-[#24082c] transition-colors hover:bg-white">Studio login <ArrowRight className="h-3.5 w-3.5" aria-hidden /></Link>
          </div>
        </div>
      </header>

      <main>
        {/* The hero is one framed stage, like a camera's screen: the title above, the live plaque as the subject. */}
        <section aria-labelledby="home-title" data-mood="plum" className="pt-2 sm:px-5 md:px-6 md:pt-4">
          <div className="hero-frame mx-auto max-w-[1240px] px-5 pb-14 pt-8 sm:px-8 md:pb-12 md:pt-14">
            <div className="ink-pool stage-in mx-auto max-w-3xl text-center" style={{ ["--d" as string]: "0ms" }}>
              <p className="mb-5 text-sm font-medium tracking-[0.04em] text-[var(--gold)]">For the studios behind the moments</p>
              <h1 id="home-title" className="hero-title font-display mx-auto">
                <span className="block">Beautiful moments.</span>
                <span className="block italic text-[var(--gold)]">Made to be shared.</span>
              </h1>
              <p className="mx-auto mt-5 max-w-md text-base leading-relaxed text-white/70 sm:text-lg">
                Live photo galleries and printed albums that play video, under your studio&rsquo;s name.
              </p>
              <div className="mt-7 flex flex-wrap justify-center gap-3">
                <ButtonLink href="/pricing" size="lg">Explore plans <ArrowRight className="h-4 w-4" aria-hidden /></ButtonLink>
                <ButtonLink href="/scan" size="lg" variant="glass"><ScanLine className="h-4 w-4" aria-hidden /> Scan an album</ButtonLink>
              </div>
            </div>

            <div className="mt-12 md:mt-14">
              <LiveDemo
                first={newEvening()}
                left={
                  <div className="flex h-full flex-col justify-between gap-10">
                    <dl className="grid grid-cols-2 gap-x-6 gap-y-6 lg:grid-cols-1 lg:gap-0">
                      {FACTS.map((f) => (
                        <div key={f.big} className="hero-fact">
                          <dt className="font-display text-[1.6rem] leading-none">{f.big}</dt>
                          <dd className="mt-1.5 max-w-[13rem] text-[13px] leading-snug text-white/60">{f.small}</dd>
                        </div>
                      ))}
                    </dl>
                    <Link href="/scan" className="album-card group">
                      <span className="album-thumb" style={{ background: paint() }}>
                        <span className="album-play"><Play className="h-3.5 w-3.5 translate-x-px fill-current" aria-hidden /></span>
                      </span>
                      <span className="flex items-end justify-between gap-3 px-3.5 pb-3 pt-2.5">
                        <span className="text-[13px] leading-tight"><b className="block font-semibold">Scan a printed album</b><span className="text-white/60">Watch a page play its video</span></span>
                        <span className="found-go transition-transform group-hover:translate-x-0.5"><ArrowUpRight className="h-3.5 w-3.5" aria-hidden /></span>
                      </span>
                    </Link>
                  </div>
                }
              />
            </div>
          </div>
        </section>

        {/* How it works: a contact sheet of the night with the found guest pinned across it, and the three moments. */}
        <section id="features" aria-labelledby="moments-title" data-mood="night" className="scroll-mt-20">
          <div className="mx-auto grid max-w-6xl items-center gap-14 px-5 py-20 sm:px-8 md:grid-cols-[1.05fr_1fr] md:gap-16 md:py-28">
            <div className="relative pb-8" aria-hidden>
              <div className="collage">
                <div className="mosaic">
                  {TILES.map(([c, r, cs, rs], i) => (
                    <span key={i} className="mosaic-tile" data-you={i === 0 || undefined} style={{ gridArea: `${r} / ${c} / span ${rs} / span ${cs}`, background: tiles[i] }}>
                      {i === 0 && <span className="you-tag">You</span>}
                    </span>
                  ))}
                </div>
                <span className="collage-arrow left-3"><ChevronLeft className="h-4 w-4" /></span>
                <span className="collage-arrow right-3"><ChevronRight className="h-4 w-4" /></span>
              </div>
              <div className="pinned-card">
                <span className="demo-selfie pinned-selfie" data-on />
                <span className="text-[13px] leading-tight">
                  <b className="block font-display text-xl font-semibold leading-none">Found you</b>
                  <span className="mt-1 block text-[#5b3a46]">in 14 photos, from one selfie</span>
                </span>
              </div>
            </div>
            <div>
              <h2 id="moments-title" className="max-w-md font-display text-4xl leading-[1.05] sm:text-5xl">From the first photo to the printed album.</h2>
              <ol className="mt-10">
                {MOMENTS.map(({ when, title, text }, i) => (
                  <li key={title} className="moment-row">
                    <span className="font-display text-2xl leading-none tabular-nums text-[var(--gold)]">{String(i + 1).padStart(2, "0")}</span>
                    <div>
                      <p className="text-sm text-[var(--gold)]">{when}</p>
                      <h3 className="mt-1 font-display text-[1.7rem] leading-tight">{title}</h3>
                      <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-white/65">{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        {/* Every occasion: a wall of words with photos set between them, framed by a viewfinder. */}
        <section id="occasions" aria-labelledby="occasions-title" className="scroll-mt-20 px-5 sm:px-8">
          <div className="viewfinder mx-auto max-w-6xl px-3 py-14 text-center sm:px-10 md:py-20">
            <h2 id="occasions-title" className="sr-only">Every occasion you shoot</h2>
            <OccasionWall />
            <p className="mx-auto mt-8 max-w-md text-base leading-relaxed text-white/70">Every occasion gets its own live gallery, its own QR code and its own album, under your name.</p>
          </div>
        </section>

        <section aria-labelledby="studio-heading" data-mood="wine" className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-20 sm:px-8 md:grid-cols-[1fr_auto] md:py-28">
          <div>
            <h2 id="studio-heading" className="max-w-xl font-display text-4xl leading-[1.05] sm:text-5xl">Make every gallery feel like your studio.</h2>
            <p className="mt-4 max-w-md text-base leading-relaxed text-white/70">Plans for one photographer or a whole studio, with your name, colours and logo on everything guests see.</p>
          </div>
          <Link href="/pricing" className="plan-orb justify-self-start md:justify-self-end">
            <span>Find your<br />plan</span>
            <ArrowUpRight className="h-5 w-5" aria-hidden />
          </Link>
        </section>
        <div className="mx-auto max-w-6xl px-5 sm:px-8"><RecentAlbums /></div>
      </main>

      <SiteFooter />
    </div>
  );
}
