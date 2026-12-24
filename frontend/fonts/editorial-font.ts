import localFont from "next/font/local";

// Only public editorial pages load this family. Workspace headings keep their
// more readable small-size serif; buttons and body copy keep Plus Jakarta Sans.
export const editorialFont = localFont({
  src: [
    { path: "../assets/fonts/bodoni-moda-normal.woff2", weight: "400 900", style: "normal" },
    { path: "../assets/fonts/bodoni-moda-italic.woff2", weight: "400 900", style: "italic" },
  ],
  variable: "--font-bodoni",
  display: "swap",
  fallback: ["Georgia"],
  adjustFontFallback: "Times New Roman",
});
