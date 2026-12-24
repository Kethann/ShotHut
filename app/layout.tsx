import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { headers } from "next/headers";
import { ToastProvider } from "@/frontend/components/ui/toast";
import { NativeBridge } from "@/frontend/components/platform/native-bridge";
import { ServiceWorkerRegistrar } from "@/frontend/components/platform/pwa";
import { brandStyle, themeClass } from "@/shared/branding";
import { resolveHostBrand } from "@/backend/auth/tenant-host";
import { cn } from "@/shared/utils";
import { SilkBackdrop } from "@/frontend/components/layout/silk-motion";
import { SmoothScroll } from "@/frontend/components/layout/smooth-scroll";
import { DEVICE_TIER_SCRIPT } from "@/frontend/browser/device-tier";
import "./globals.css";

const jakarta = localFont({ src: "../frontend/assets/fonts/plus-jakarta-sans-normal.woff2", weight: "200 800", style: "normal", variable: "--font-jakarta", display: "swap", fallback: ["Arial"] });
// Display: Cormorant Garamond, the high-contrast serif of wedding stationery and studio albums. Body: Plus Jakarta Sans.
const display = localFont({
  src: [
    { path: "../frontend/assets/fonts/cormorant-garamond-normal.woff2", weight: "500 600", style: "normal" },
    { path: "../frontend/assets/fonts/cormorant-garamond-italic.woff2", weight: "500 600", style: "italic" },
  ],
  variable: "--font-cormorant", display: "swap", fallback: ["Georgia"], adjustFontFallback: "Times New Roman",
});
// Script: invitation names and short keepsake captions, never controls or body copy. Loaded on demand.
const script = localFont({ src: "../frontend/assets/fonts/great-vibes-normal.woff2", weight: "400", style: "normal", variable: "--font-script", display: "swap", preload: false, fallback: ["Snell Roundhand", "cursive"], adjustFontFallback: false });

export async function generateMetadata(): Promise<Metadata> {
  const brand = await resolveHostBrand((await headers()).get("host")).catch(() => null);
  const name = brand?.branding.portal_title ?? "ShotHut";
  return {
    title: { default: name, template: `%s · ${name}` },
    description: "Scan a printed photo and watch it come alive.",
    applicationName: name,
    // A studio's own domain installs as the studio's app.
    manifest: `/api/manifest/${brand?.slug ?? "app"}`,
    // Tab and home-screen icons come from the same generated icon as the manifest.
    icons: {
      icon: [{ url: `/api/manifest/${brand?.slug ?? "app"}/icon?size=192`, type: "image/png", sizes: "192x192" }],
      apple: [{ url: `/api/manifest/${brand?.slug ?? "app"}/icon?size=192`, sizes: "192x192" }],
    },
    appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: name },
    formatDetection: { telephone: false },
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: "#160b1d",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // A studio's own domain is themed before anyone signs in.
  const brand = await resolveHostBrand((await headers()).get("host")).catch(() => null);
  return (
    <html
      lang="en"
      // In-page links glide (globals.css); this tells Next to jump, not glide, when it changes page.
      data-scroll-behavior="smooth"
      className={cn(jakarta.variable, display.variable, script.variable, brand && themeClass(brand.branding.theme_preset))}
      style={brand ? brandStyle(brand.branding) : undefined}
      // data-perf is set on <html> by the head script below, before React loads.
      suppressHydrationWarning
    >
      <head>
        {/* Device tier (lite/full) before the first paint, so slow phones never start on the heavy effects. */}
        <script dangerouslySetInnerHTML={{ __html: DEVICE_TIER_SCRIPT }} />
      </head>
      <body className="app-bg font-sans">
        <ToastProvider>
          <NativeBridge />
          <ServiceWorkerRegistrar />
          {children}
          <SilkBackdrop />
          <SmoothScroll />
        </ToastProvider>
      </body>
    </html>
  );
}
