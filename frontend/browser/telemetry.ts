"use client";
/** Fire-and-forget client telemetry (camera/WebGL errors by device). Never throws. */
export function reportTelemetry(kind: string, message: string, projectId?: string | null, meta?: Record<string, string | number | boolean | null>) {
  try {
    const body = JSON.stringify({ kind, message: message.slice(0, 1900), projectId: projectId ?? null, meta });
    if (navigator.sendBeacon) navigator.sendBeacon("/api/telemetry", new Blob([body], { type: "application/json" }));
    else void fetch("/api/telemetry", { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
  } catch {
    /* telemetry must never break the experience */
  }
}

type DeviceKind = "phone" | "tablet" | "desktop";
type SystemKind = "iOS" | "iPadOS" | "Android" | "Windows" | "macOS" | "ChromeOS" | "Linux" | "Other";

/** Device type and system only (nothing that identifies the person), for the studio's "views by device". */
export function deviceInfo(ua: string = navigator.userAgent, touchPoints: number = navigator.maxTouchPoints ?? 0): { device: DeviceKind; os: SystemKind } {
  // iPads since iPadOS 13 say "Macintosh"; only a touch screen tells them apart from a Mac.
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && touchPoints > 1)) return { device: "tablet", os: "iPadOS" };
  if (/iPhone|iPod/.test(ua)) return { device: "phone", os: "iOS" };
  if (/Android/.test(ua)) return { device: /Mobile/.test(ua) ? "phone" : "tablet", os: "Android" };
  if (/CrOS/.test(ua)) return { device: "desktop", os: "ChromeOS" };
  if (/Windows/.test(ua)) return { device: "desktop", os: "Windows" };
  if (/Macintosh|Mac OS X/.test(ua)) return { device: "desktop", os: "macOS" };
  if (/Linux/.test(ua)) return { device: "desktop", os: "Linux" };
  return { device: /Mobi/.test(ua) ? "phone" : "desktop", os: "Other" };
}

function beacon(url: string, payload: object) {
  const body = JSON.stringify(payload);
  if (navigator.sendBeacon) navigator.sendBeacon(url, new Blob([body], { type: "application/json" }));
  else void fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body, keepalive: true });
}

export function track(projectId: string, kind: "scan" | "cta") {
  try {
    beacon("/api/track", kind === "scan" ? { projectId, kind, ...deviceInfo() } : { projectId, kind });
  } catch {
    /* ignore */
  }
}

/** A guest opened an event gallery: counted once per visit (tab) by device type and system. */
export function trackGalleryView(eventId: string) {
  try {
    const key = `arl.view.${eventId}`;
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
    beacon("/api/views", { eventId, ...deviceInfo() });
  } catch {
    /* ignore */
  }
}
