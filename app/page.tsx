import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Camera, Check, Fingerprint, LogIn, MessageCircle, Play, QrCode, ScanLine } from "lucide-react";
import { BrandMark } from "@/frontend/components/ui/brand-mark";
import { LiveDemo } from "@/frontend/components/home/live-demo";
import { MobileMenu } from "@/frontend/components/home/mobile-menu";
import { GlassBackdrop } from "@/frontend/components/home/glass-backdrop";
import { ScrollProgress } from "@/frontend/components/layout/scroll-progress";
import { CardLight } from "@/frontend/components/home/card-light";
import { RecentAlbums } from "@/frontend/components/home/recent-albums";
import { SiteFooter } from "@/frontend/components/layout/site-footer";
import { newEvening } from "@/shared/home-demo";
import { editorialFont } from "@/frontend/fonts/editorial-font";
import styles from "./home.module.css";

export const metadata: Metadata = {
  title: { absolute: "ShotHut — made of moments, meant to be shared" },
  description: "Live photo galleries, selfie photo discovery, and printed albums that play video. A beautiful home for every moment, under your studio’s name.",
};
export const dynamic = "force-dynamic";

const FEATURES = [
  { icon: QrCode, number: "01", title: "One little scan,", accent: "everyone’s in", text: "A QR on the table puts the whole celebration on their phones, right in the browser.", className: "share" },
  { icon: Fingerprint, number: "02", title: "A familiar face,", accent: "a lovely find", text: "One selfie brings their photos to the top: less scrolling through the crowd, more moments to keep.", className: "find" },
  { icon: Camera, number: "03", title: "Your", accent: "custom studio portal", text: "Your logo, your colours, your name. Give every gallery the same care you give every photograph.", className: "brand" },
] as const;

export default function Home() {
  const first = newEvening();

  return (
    <div className={`${editorialFont.variable} ${styles.home} safe-top`}>
      <GlassBackdrop />
      <ScrollProgress />
      <CardLight />
      <a href="#main" className={styles.skipLink}>Skip to content</a>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <Link href="/" className={`font-wordmark ${styles.wordmark}`} aria-label="ShotHut home">
            <BrandMark className="h-8 w-8" />
            <span>ShotHut<span className={styles.brandPeriod}>.</span></span>
          </Link>
          <nav className={styles.nav} aria-label="Main navigation">
            <a href="#experience">Experience</a>
            <a href="#albums">AR albums</a>
            <Link href="/pricing">Pricing</Link>
            <Link href="/contact">Contact</Link>
          </nav>
          <div className={styles.headerActions}>
            <Link href="/scan" className={styles.headerScan}><ScanLine size={17} strokeWidth={1.7} aria-hidden /> Scan</Link>
            <Link href="/login" className={styles.login}><LogIn size={17} strokeWidth={1.7} aria-hidden /> Studio login</Link>
            <MobileMenu className={styles.mobileMenu} />
          </div>
        </div>
      </header>

      <main id="main" tabIndex={-1}>
        <section className={styles.hero} aria-labelledby="home-title" data-mood="plum">
          <div className={styles.heroCopy}>
            <p className={styles.eyebrow}>For the moments worth keeping</p>
            <h1 id="home-title" className={styles.heroTitle}>
              <span className={styles.heroLead}>Made of</span>{" "}
              <em className={`text-gold ${styles.heroMoment}`}>moments</em>{" "}
              <span className={styles.heroSignature}>Meant to be shared</span>
            </h1>
            <div className={styles.heroDetails}>
              <p className={styles.intro}>Live galleries, photos found with a selfie and printed albums that play your films, all under your studio’s name.</p>
              <div className={styles.heroActions}>
                <Link href="/pricing" className={styles.primaryButton}>Explore plans <ArrowRight size={18} strokeWidth={1.7} aria-hidden /></Link>
                <Link href="/scan" className={styles.textButton}>Scan <ScanLine size={18} strokeWidth={1.7} aria-hidden /></Link>
              </div>
              <p className={styles.heroNote}><Check size={14} aria-hidden /> For photo studios, with no app for guests</p>
            </div>
            <a href="#experience" className={styles.discover}><span><ArrowDown size={15} aria-hidden /></span> Discover the experience</a>
          </div>

          <div className={styles.heroVisual}>
            <div className={styles.previewHeading}><span className={styles.previewDot} /> A celebration, coming together <span>LIVE PREVIEW</span></div>
            <div className={styles.cardStage}>
              <div className={`${styles.photoEcho} ${styles.photoEchoLeft}`} aria-hidden><span /><small>the little things</small></div>
              <div className={`${styles.photoEcho} ${styles.photoEchoRight}`} aria-hidden><span /><small>worth keeping</small></div>
              <span className={styles.stageNote} aria-hidden>a little piece<br /><em className="text-gold">of that day</em></span>
              <LiveDemo first={first} className={styles.liveCard} />
            </div>
          </div>
        </section>

        <div className={styles.occasionStrip} aria-label="Made for every celebration">
          <p className={styles.occasionLabel}>For every chapter of life</p>
          <ul className={styles.occasionList} role="list">
            <li>Weddings</li>
            <li>Birthdays</li>
            <li>Celebrations</li>
            <li className="text-gold">and all the in-between</li>
          </ul>
        </div>

        <section id="experience" className={styles.experience} aria-labelledby="experience-title" data-mood="night" tabIndex={-1}>
          <div className={styles.sectionHeading}>
            <div>
              <p className={styles.eyebrow}>From your lens to their lives</p>
              <h2 id="experience-title"><span>Good photos,</span>{" "}<em className="text-gold">better together</em></h2>
            </div>
            <p>You catch the fleeting moments,{" "}<br />we help them find their people</p>
          </div>
          <div className={styles.features}>
            {FEATURES.map(({ icon: Icon, number, title, accent, text, className }) => (
              <article key={number} className={`${styles.feature} ${styles[className]}`} data-light>
                <div className={styles.featureTop}><span className={styles.featureIcon}><Icon size={19} strokeWidth={1.7} aria-hidden /></span><span>{number}</span></div>
                <div className={styles.featureArt} aria-hidden>
                  {className === "share" && <div className={styles.qrArt}><span className={styles.qrOrbit} /><span className={styles.qrCard}><QrCode size={66} strokeWidth={1.3} /><small>BE PART OF THE MOMENT</small></span><span className={styles.qrSpark}>✦</span></div>}
                  {className === "find" && <div className={styles.matchArt}><span /><span><i>You</i></span><span /><span className={styles.matchCaption}><Fingerprint size={13} /> A familiar face, found</span></div>}
                  {className === "brand" && <div className={styles.brandArt}><span className={styles.brandCrest}>✳</span><span className="text-gold">Your Studio</span><small>BEAUTIFULLY, UNMISTAKABLY YOU.</small><div><i /><i /><i /></div></div>}
                </div>
                <h3><span>{title}</span>{" "}<em>{accent}</em></h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>

        <section id="albums" className={styles.albums} aria-labelledby="album-title" data-mood="wine" tabIndex={-1}>
          <div className={styles.albumArt} aria-hidden data-light data-reveal>
            <span className={styles.albumArtLabel}>THE NEXT CHAPTER</span>
            <span className={styles.albumOrbit} />
            <div className={styles.book}>
              <div className={styles.bookLeft}><span><b>A day</b> <b>to remember</b></span><i /><small>THE WEDDING COLLECTION</small><span className={styles.bookFlower}>✳</span></div>
              <div className={styles.bookRight}><div className={styles.bookPhoto} /><small>Some moments deserve a replay</small></div>
              <div className={styles.bookCover}><span>THE WEDDING<br />COLLECTION</span></div>
            </div>
            <div className={styles.albumPhone}><span /><div><span className={styles.film}><i /><i /><i /></span><b className={styles.filmBar} /><ScanLine size={22} strokeWidth={1.2} /><span className={styles.phonePlay}><Play size={19} fill="currentColor" /></span></div><small>THE MEMORY PLAYS ON</small></div>
            <div className={styles.filmChip}><span><Play size={15} fill="currentColor" /></span><div>Still a photo, now a feeling<small>Scan the print to relive the moment</small></div></div>
          </div>
          <div className={styles.albumCopy}>
            <p className={styles.eyebrow}>Meet the living album</p>
            <h2 id="album-title"><span>A photograph,</span>{" "}<em className="text-gold">with an encore</em></h2>
            <p>The laugh behind the smile, the dance behind the still: point your phone at a printed photo and watch its video come alive on the page.</p>
            <Link href="/scan" className={styles.primaryButton}>Scan an album <ScanLine size={19} strokeWidth={1.7} aria-hidden /></Link>
            <span className={styles.albumNote}>For albums created with ShotHut</span>
          </div>
        </section>

        <section className={styles.closing} aria-labelledby="studio-heading" data-mood="plum">
          <div className={styles.closingMain}>
            <div className={styles.closingCopy}>
              <p className={styles.eyebrow}><Camera size={16} strokeWidth={1.7} aria-hidden /> Made for the people behind the lens</p>
              <h2 id="studio-heading"><span>Your work<span className="sr-only">,</span></span>{" "}<em className="text-gold">their memories</em></h2>
              <p className={styles.closingDescription}>Make the handover as beautiful as the photographs. A gallery that feels like your studio, ready for everyone who was there.</p>
              <div className={styles.closingActions}>
                <Link href="/pricing" className={styles.primaryButton}>Explore plans <ArrowRight size={18} strokeWidth={1.7} aria-hidden /></Link>
                <Link href="/contact" className={styles.textButton}><MessageCircle size={17} strokeWidth={1.7} aria-hidden /> Talk to us</Link>
              </div>
            </div>
            <div className={styles.closingArt} aria-hidden data-light data-reveal>
              <div className={styles.closingPrintBack}><span /></div>
              <div className={styles.closingPrint}>
                <div className={styles.closingPrintPhoto}><span>THE WEDDING COLLECTION</span></div>
                <span className={styles.closingPrintCaption}>Keep this feeling</span>
              </div>
              <div className={styles.closingMiniPrint}><span /></div>
              <span className={styles.closingSeal}><Check size={14} strokeWidth={1.8} /> Your moments, together</span>
            </div>
          </div>
          <div className={styles.closingBottom}>
            <p><Check size={14} strokeWidth={1.8} aria-hidden /> No app for guests, just the moments</p>
            <Link href="/login" className={styles.closingLogin}>Already with us? <span>Studio login <ArrowUpRight size={14} strokeWidth={1.7} aria-hidden /></span></Link>
          </div>
        </section>
        <div className={styles.recent}><RecentAlbums /></div>
      </main>
      <SiteFooter />
    </div>
  );
}
