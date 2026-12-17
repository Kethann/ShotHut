import type { Metadata, Viewport } from "next";
import { Cormorant_Garamond, Great_Vibes, Plus_Jakarta_Sans } from "next/font/google";
import { headers } from "next/headers";
import { ToastProvider } from "@/components/ui/toast";
import { NativeBridge } from "@/components/native-bridge";
import { ServiceWorkerRegistrar } from "@/components/pwa";
import { brandStyle, themeClass } from "@/lib/branding";
import { resolveHostBrand } from "@/lib/tenant-host";
import { cn } from "@/lib/utils";
import { SilkBackdrop } from "@/components/silk-motion";
import { SmoothScroll } from "@/components/smooth-scroll";
import "./globals.css";

const jakarta = Plus_Jakarta_Sans({ subsets: ["latin"], variable: "--font-jakarta", display: "swap" });
// Display: Cormorant Garamond, the high-contrast serif of wedding stationery and studio albums. Body: Plus Jakarta Sans.
const display = Cormorant_Garamond({ subsets: ["latin"], weight: ["500", "600"], style: ["normal", "italic"], variable: "--font-cormorant", display: "swap" });
// Script: only for names written like an invitation (the home page's demo card). Loaded on demand, not preloaded.
const script = Great_Vibes({ subsets: ["latin"], weight: "400", variable: "--font-script", display: "swap", preload: false });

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
    >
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
