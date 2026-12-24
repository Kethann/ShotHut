import { Play } from "lucide-react";
import { newEvening, paint } from "@/shared/home-demo";

/**
 * The hero's picture of everything a studio gives a celebration, laid out like a table after the event: the printed
 * album open at a page that plays its film, a guest's phone with the live gallery filling up in front of it, the QR
 * card guests scan to join, the moment a selfie finds them, and a strip of the night's prints along the bottom.
 * Every visit is a new made-up celebration (see shared/home-demo). Purely illustrative, so hidden from screen readers:
 * the words beside it say the same things.
 */
export function HeroShowcase() {
  const ev = newEvening();
  const yours = ev.photos.filter((p) => p.you);
  const foundIn = 6 + Math.floor(Math.random() * 15);
  const strip = ev.photos.slice(0, 3).map((p) => ({ t: p.t, paint: paint() }));
  const albumPage = paint();

  return (
    <div className="hs" aria-hidden>
      <span className="hs-tag">[ Your studio&rsquo;s name ]</span>

      {/* the printed album, open: the names on the left page, a photo that plays its film on the right */}
      <div className="hs-book">
        <div className="hs-page hs-page-l">
          <span className="hs-names">{ev.title}</span>
          <span className="hs-rule" />
          <span className="hs-sub">{ev.event}</span>
        </div>
        <div className="hs-page hs-page-r">
          <span className="hs-print" style={{ background: albumPage }}>
            <span className="hs-film-bar"><span /></span>
          </span>
          <span className="hs-play"><Play className="hs-play-icon" /> Play film</span>
        </div>
      </div>

      {/* a guest's phone: the live gallery, photos landing one after another */}
      <div className="hs-phone">
        <div className="hs-screen">
          <div className="hs-app-head">
            <span className="min-w-0">
              <b className="hs-app-title">{ev.title}</b>
              <span className="hs-app-sub">{ev.total.toLocaleString("en-IN")} photos</span>
            </span>
            <span className="hs-live"><span className="live-dot" />Live</span>
          </div>
          <div className="hs-grid">
            {ev.photos.map((p) => (
              <span key={p.id} className="hs-cell" data-you={p.you || undefined} style={{ background: p.paint, ["--i" as string]: p.arrive }} />
            ))}
          </div>
        </div>
      </div>

      {/* the card on every table: one QR opens the gallery */}
      <div className="hs-qr">
        <QrMark />
        <span className="hs-qr-text">Scan to join<br />the live gallery</span>
      </div>

      {/* the moment a selfie finds them */}
      <div className="hs-found">
        <span className="hs-faces">
          <span style={{ background: ev.selfie }} />
          {yours.slice(0, 2).map((p) => <span key={p.id} style={{ background: p.paint }} />)}
        </span>
        <span className="hs-found-text"><b>Found you</b> in {foundIn} photos</span>
      </div>

      {/* the night's prints, each with the time it was taken */}
      <div className="hs-strip">
        {strip.map((s, i) => (
          <figure key={i} className="hs-frame" style={{ ["--r" as string]: `${[-3, 1.5, 4][i]}deg` }}>
            <span className="hs-frame-photo" style={{ background: s.paint }} />
            <figcaption>{s.t}</figcaption>
          </figure>
        ))}
      </div>
    </div>
  );
}

/**
 * A QR-like mark: the three corner finder squares and a fixed scatter of modules. Decorative only: it encodes
 * nothing, so a phone that tries to scan it simply finds nothing, rather than opening a gallery that isn't there.
 */
function QrMark() {
  const n = 21;
  const finder = (x: number, y: number) => x < 8 && y < 8 || x >= n - 8 && y < 8 || x < 8 && y >= n - 8;
  const cells: [number, number][] = [];
  let seed = 7;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      seed = (seed * 9301 + 49297) % 233280;
      if (!finder(x, y) && seed / 233280 < 0.46) cells.push([x, y]);
    }
  }
  const eye = (x: number, y: number) => (
    <g key={`${x}-${y}`}>
      <rect x={x + 0.5} y={y + 0.5} width={6} height={6} fill="none" stroke="currentColor" strokeWidth={1} />
      <rect x={x + 2} y={y + 2} width={3} height={3} fill="currentColor" />
    </g>
  );
  return (
    <svg viewBox={`0 0 ${n} ${n}`} className="hs-qr-mark" shapeRendering="crispEdges">
      {cells.map(([x, y]) => <rect key={`${x}.${y}`} x={x} y={y} width={1} height={1} fill="currentColor" />)}
      {eye(0, 0)}
      {eye(n - 7, 0)}
      {eye(0, n - 7)}
    </svg>
  );
}
