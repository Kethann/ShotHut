// The ShotHut mark (two photo prints and a gold spark) as SVG, drawn on a 48-unit grid like frontend/components/ui/brand-mark.tsx.
const BRAND = "#e0112b";
const BRAND_2 = "#8c0a1d";
const GOLD = "#e2bd78";

const defs = `<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${BRAND}"/><stop offset="1" stop-color="${BRAND_2}"/></linearGradient>
  <linearGradient id="ph" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${GOLD}"/><stop offset="1" stop-color="${BRAND}"/></linearGradient>
</defs>`;

const art = `
  <g transform="rotate(-11 22 25)"><rect x="11" y="12" width="19" height="23" rx="2.6" fill="#fff" fill-opacity="0.32"/></g>
  <g transform="rotate(7 27 25)">
    <rect x="16.5" y="12.5" width="19" height="23" rx="2.6" fill="#fff"/>
    <rect x="18.5" y="14.5" width="15" height="13.5" rx="1.4" fill="url(#ph)"/>
    <path d="M19.5 26.5l3.6-4.2 2.6 2.8 1.9-1.9 4.9 3.3z" fill="#fff" fill-opacity="0.55"/>
  </g>
  <path d="M37 7.5l1.25 3.25L41.5 12l-3.25 1.25L37 16.5l-1.25-3.25L32.5 12l3.25-1.25z" fill="${GOLD}"/>`;

/** Full square, no transparency (iOS, Android legacy, store listings). The art is centred with a little air. */
export const squareSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">${defs}
  <rect width="48" height="48" fill="url(#bg)"/>
  <g transform="translate(2.4 2.4) scale(0.9)">${art}</g></svg>`;

/** Art only, transparent, inside Android's adaptive-icon safe zone (the middle 66%). */
export const foregroundSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">${defs}
  <g transform="translate(9.6 9.6) scale(0.6)">${art}</g></svg>`;

/** Rounded tile with margin (macOS and Windows): 824/1024 of the canvas, like Apple's icon grid. */
export const tileSvg = (size) => `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 48 48">${defs}
  <g transform="translate(4.69 4.69) scale(0.8047)">
    <rect width="48" height="48" rx="10.6" fill="url(#bg)"/>
    <rect x="0.4" y="0.4" width="47.2" height="47.2" rx="10.3" fill="none" stroke="#fff" stroke-opacity="0.16" stroke-width="0.6"/>
    <g transform="translate(2.4 2.4) scale(0.9)">${art}</g>
  </g></svg>`;

/** Splash / launch screen: the tile centred on the app background. */
export const splashSvg = (w, h, bg) => {
  const side = Math.round(Math.min(w, h) * 0.22);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="${bg}"/>
  <svg x="${(w - side) / 2}" y="${(h - side) / 2}" width="${side}" height="${side}" viewBox="0 0 48 48">${defs}
    <rect width="48" height="48" rx="10.6" fill="url(#bg)"/><g transform="translate(2.4 2.4) scale(0.9)">${art}</g></svg></svg>`;
};
