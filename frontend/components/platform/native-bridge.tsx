"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { isAppDownloadLink, saveUrlInApp } from "@/frontend/browser/native/files";
import { ourQrPath } from "@/shared/qr-links";

/**
 * Inside the iPhone / Android apps:
 *  - Universal Links / App Links and shothut:// links open the page in the app (only ShotHut pages).
 *  - Android's back button goes back, or leaves the app from the first page.
 *  - iPhone: photo download links go to the share sheet ("Save Image") instead of opening the file.
 */
export function NativeBridge() {
  const router = useRouter();
  useEffect(() => {
    let remove: (() => void) | undefined;
    let alive = true;
    (async () => {
      const { Capacitor } = await import("@capacitor/core");
      if (!Capacitor.isNativePlatform() || !alive) return;
      const { App } = await import("@capacitor/app");

      const open = (url: string) => {
        // shothut://gallery/<slug> → https://x/gallery/<slug>, then the same rules as the QR scanner.
        const asHttps = url.replace(/^shothut:\/\//i, "https://app.invalid/");
        const path = ourQrPath(asHttps) ?? safeSamePath(url);
        if (path) router.push(path);
      };
      const handle = await App.addListener("appUrlOpen", ({ url }) => open(url));
      const back = await App.addListener("backButton", ({ canGoBack }) => {
        if (canGoBack) window.history.back();
        else void App.minimizeApp();
      });

      const onClick = (e: MouseEvent) => {
        if (e.defaultPrevented || e.button !== 0) return;
        const a = (e.target as Element | null)?.closest?.("a[href]");
        if (!(a instanceof HTMLAnchorElement) || !isAppDownloadLink(a)) return;
        e.preventDefault();
        void saveUrlInApp(a.href, "photo.jpg").catch((err: unknown) => {
          window.alert(err instanceof Error ? err.message : "Couldn't save the photo. Try again.");
        });
      };
      document.addEventListener("click", onClick, true);

      remove = () => {
        void handle.remove();
        void back.remove();
        document.removeEventListener("click", onClick, true);
      };
      if (!alive) remove();
    })();
    return () => {
      alive = false;
      remove?.();
    };
  }, [router]);
  return null;
}

/** An App Link on our own host for a page that isn't a QR target (e.g. /studio): open it as is. */
function safeSamePath(url: string): string | null {
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" || u.host !== window.location.host) return null;
    return `${u.pathname}${u.search}`;
  } catch {
    return null;
  }
}
