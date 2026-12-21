import localFont from "next/font/local";

// A magazine-style accent for the homepage's two short headline leads.
// Keep it out of body copy and controls, where Jakarta is easier to read.
export const homeHeadlineFont = localFont({
  src: "../assets/fonts/anton-normal.woff2",
  weight: "400",
  style: "normal",
  variable: "--font-anton",
  display: "swap",
  fallback: ["Arial Narrow", "Arial"],
  adjustFontFallback: "Arial",
});
