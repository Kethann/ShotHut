/**
 * The occasions a studio shoots, set as a wall of words where each word is lettered for its own day, with rendered
 * objects standing in for letters (see scripts/generators/lettering.py): the i of Weddings is a solitaire ring seen side-on,
 * Haldi is filled with turmeric paste and dotted with a marigold, Sangeet is caught in a stage light, Mehendi is
 * stained with henna, Receptions has a string of lights hung over it, and the i of Birthday is a lit candle.
 *
 * Screen readers get the plain words: the lettered versions are hidden from them.
 */
export function OccasionWall() {
  return (
    <>
      <p className="sr-only">Weddings, from the haldi morning to sangeet and mehendi nights, receptions, and every birthday after.</p>
      {/* Set like a wedding programme: the occasions in display type, the words that join them in gold script, the
          lines falling left, right and centre as on a hand-set invitation. */}
      <p className="programme font-display" aria-hidden>
        <span className="pg-line pg-start">
          <span className="pg-hero w-weddings">Wedd<Ring />ngs</span>
        </span>
        <span className="pg-line pg-end">
          <span className="pg-join">from the</span> <span className="pg-word w-haldi italic">Hald<Marigold /></span> <span className="pg-join">morning</span>
        </span>
        <span className="pg-line pg-center">
          <span className="pg-join">to</span> <span className="pg-word w-sangeet">Sangeet</span> <span className="pg-word w-and italic">&amp;</span> <span className="pg-word w-mehendi italic">Mehendi</span> <span className="pg-join">nights</span>
        </span>
        <span className="pg-line pg-start pg-indent">
          <span className="pg-word w-receptions italic">Receptions<FairyLights /></span><span className="pg-word">,</span>
        </span>
        <span className="pg-line pg-end">
          <span className="pg-join">and every</span> <span className="pg-word">B<Candle />rthday</span> <span className="pg-join">after</span>
        </span>
      </p>
    </>
  );
}

/** A solitaire ring standing on its band: the band is the stem of the i, the stone its dot, and the stone glints. */
function Ring() {
  return (
    <span className="glyph glyph-ring">
      <img src="/lettering/glyph-ring.webp" alt="" draggable={false} />
      <span className="glyph-glint" />
    </span>
  );
}

/** The i of Haldi: a stem of the same turmeric as the word, a marigold in place of the dot. */
function Marigold() {
  return (
    <span className="glyph glyph-marigold">
      <span className="glyph-stem" />
      <img src="/lettering/glyph-marigold.webp" alt="" draggable={false} />
    </span>
  );
}

/** The i of Birthdays: a striped wax candle, its flame flickering on its own layer. */
function Candle() {
  return (
    <span className="glyph glyph-candle">
      <img src="/lettering/glyph-candle.webp" alt="" draggable={false} />
      <img src="/lettering/glyph-flame.webp" alt="" draggable={false} className="glyph-flame" />
    </span>
  );
}

/** A string of warm lights hung over the word in a loose curve, the bulbs glowing out of step. */
function FairyLights() {
  // on the curve y = 8 + 72·t·(1 − t) of a 100 × 36 box: the same curve as the wire
  const bulbs = Array.from({ length: 13 }, (_, k) => {
    const t = (k + 0.5) / 13;
    return { x: t * 100, y: ((8 + 72 * t * (1 - t)) / 36) * 100, d: ((k * 7) % 11) * 0.37, w: 2.4 + ((k * 5) % 7) * 0.35 };
  });
  return (
    <span className="glyph-lights">
      <svg viewBox="0 0 100 36" preserveAspectRatio="none">
        <path d="M0 8 Q50 44 100 8" fill="none" stroke="rgb(40 22 18 / 0.9)" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
        <path d="M0 8 Q50 44 100 8" fill="none" stroke="rgb(255 220 170 / 0.25)" strokeWidth="0.6" vectorEffect="non-scaling-stroke" />
      </svg>
      {bulbs.map((b, i) => (
        <span key={i} className="glyph-bulb" style={{ left: `${b.x}%`, top: `${b.y}%`, animationDelay: `${b.d}s`, animationDuration: `${b.w}s` }} />
      ))}
    </span>
  );
}
