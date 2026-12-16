// Writes every icon size each store needs into that store's folder. Run after `cap add` (mobile folders
// are skipped until they exist):   npm run icons
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { foregroundSvg, splashSvg, squareSvg, tileSvg } from "./icon-art.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const BG = "#120305";
const written = [];

async function png(svg, file, { width, height } = {}) {
  mkdirSync(path.dirname(file), { recursive: true });
  // Render the SVG at exactly the size needed (crisp, and within sharp's pixel limit for big splashes).
  const native = Number(/width="([\d.]+)"/.exec(svg)?.[1] ?? 48);
  const density = Math.min(2400, Math.max(72, Math.ceil((72 * (width ?? native)) / native)));
  let img = sharp(Buffer.from(svg), { density });
  if (width) img = img.resize(width, height ?? width);
  await img.png({ compressionLevel: 9 }).toFile(file);
  written.push(path.relative(root, file));
}

// Shared masters (also handy for store listings and press).
await png(squareSvg(1024), path.join(root, "shared/icons/icon-square-1024.png"), { width: 1024 });
await png(tileSvg(1024), path.join(root, "shared/icons/icon-tile-1024.png"), { width: 1024 });
await png(foregroundSvg(1024), path.join(root, "shared/icons/icon-foreground-1024.png"), { width: 1024 });

// ---------- Android (Google Play) ----------
const res = path.join(root, "android/app/src/main/res");
await png(squareSvg(512), path.join(root, "android/store/play-icon-512.png"), { width: 512 });
await png(splashSvg(1024, 500, BG), path.join(root, "android/store/feature-graphic-1024x500.png"), { width: 1024, height: 500 });
if (existsSync(res)) {
  const densities = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(densities)) {
    const dir = path.join(res, `mipmap-${d}`);
    await png(squareSvg(48), path.join(dir, "ic_launcher.png"), { width: Math.round(48 * k) });
    await png(squareSvg(48), path.join(dir, "ic_launcher_round.png"), { width: Math.round(48 * k) });
    await png(foregroundSvg(108), path.join(dir, "ic_launcher_foreground.png"), { width: Math.round(108 * k) });
  }
  mkdirSync(path.join(res, "values"), { recursive: true });
  writeFileSync(
    path.join(res, "values/ic_launcher_background.xml"),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#B00E24</color>\n</resources>\n`,
  );
  // Launch screen image used by the Capacitor splash theme.
  for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    await png(splashSvg(320, 480, BG), path.join(res, `drawable-port-${d}/splash.png`), { width: Math.round(320 * k), height: Math.round(480 * k) });
    await png(splashSvg(480, 320, BG), path.join(res, `drawable-land-${d}/splash.png`), { width: Math.round(480 * k), height: Math.round(320 * k) });
  }
  await png(splashSvg(480, 480, BG), path.join(res, "drawable/splash.png"), { width: 480, height: 480 });
} else console.log("android project not added yet: skipped launcher icons");

// ---------- iOS (App Store) ----------
const xc = path.join(root, "ios/App/App/Assets.xcassets");
if (existsSync(xc)) {
  // Xcode 14+ takes one 1024 icon and makes every size; it must have no transparency.
  await sharp(Buffer.from(squareSvg(1024)), { density: 72 }).resize(1024).flatten({ background: "#b00e24" }).png()
    .toFile(path.join(xc, "AppIcon.appiconset/AppIcon-512@2x.png"));
  written.push("ios/.../AppIcon-512@2x.png");
  for (const name of ["splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"]) {
    await png(splashSvg(2732, 2732, BG), path.join(xc, "Splash.imageset", name), { width: 2732, height: 2732 });
  }
} else console.log("ios project not added yet: skipped app icon");

// ---------- Windows (Microsoft Store + installer) ----------
const win = path.join(root, "windows/build");
await png(tileSvg(256), path.join(win, "icon.png"), { width: 256 });
// icon.ico for the .exe, the installer and the taskbar: PNG-compressed entries, 16 to 256 px.
{
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const images = await Promise.all(
    sizes.map((size) => sharp(Buffer.from(tileSvg(size)), { density: 72 }).resize(size).png().toBuffer()),
  );
  const header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const e = 6 + 16 * i;
    header.writeUInt8(size >= 256 ? 0 : size, e);
    header.writeUInt8(size >= 256 ? 0 : size, e + 1);
    header.writeUInt16LE(1, e + 4); // colour planes
    header.writeUInt16LE(32, e + 6); // bits per pixel
    header.writeUInt32LE(images[i].length, e + 8);
    header.writeUInt32LE(offset, e + 12);
    offset += images[i].length;
  });
  writeFileSync(path.join(win, "icon.ico"), Buffer.concat([header, ...images]));
  written.push("windows/build/icon.ico");
}
const appx = path.join(win, "appx");
// Microsoft Store tile assets (electron-builder picks these names up from build/appx).
await png(tileSvg(50), path.join(appx, "StoreLogo.png"), { width: 50 });
await png(tileSvg(44), path.join(appx, "Square44x44Logo.png"), { width: 44 });
await png(tileSvg(150), path.join(appx, "Square150x150Logo.png"), { width: 150 });
await png(tileSvg(310), path.join(appx, "LargeTile.png"), { width: 310 });
await png(tileSvg(71), path.join(appx, "SmallTile.png"), { width: 71 });
await png(splashSvg(310, 150, "#b00e24"), path.join(appx, "Wide310x150Logo.png"), { width: 310, height: 150 });

// ---------- macOS (Mac App Store + DMG) ----------
await png(tileSvg(1024), path.join(root, "macos/build/icon.png"), { width: 1024 });

// ---------- Desktop window icon ----------
await png(tileSvg(512), path.join(root, "desktop/assets/icon.png"), { width: 512 });

console.log(`wrote ${written.length} icons`);
