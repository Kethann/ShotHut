"use client";
/**
 * Where this page is running: the iOS or Android app (Capacitor), the Windows / macOS app (Electron), or a
 * normal browser. The apps load the same hosted site, so this is the only place the UI needs to ask.
 */
export type AppShell = "ios" | "android" | "desktop" | "web";

interface DesktopBridge {
  platform: "win32" | "darwin" | "linux";
  version: string;
}

declare global {
  interface Window {
    /** Set by the desktop app's preload script (platforms/desktop/preload.cjs). */
    shothutDesktop?: DesktopBridge;
    Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
  }
}

/** Synchronous: Capacitor injects its bridge before the page's scripts run, and Electron's preload does too. */
export function appShell(): AppShell {
  if (typeof window === "undefined") return "web";
  if (window.shothutDesktop) return "desktop";
  const cap = window.Capacitor;
  if (cap?.isNativePlatform?.()) {
    const p = cap.getPlatform?.();
    if (p === "ios" || p === "android") return p;
  }
  return "web";
}

export const isMobileApp = () => {
  const s = appShell();
  return s === "ios" || s === "android";
};
