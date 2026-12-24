/**
 * How much visual work this device can take: "lite" or "full". It is written to <html data-perf> before the first
 * paint (see DEVICE_TIER_SCRIPT in the root layout), so every page's CSS and effects can use it from the start.
 * Pages that animate also watch real frame times and can still step a "full" device down to "lite".
 *
 * Lite when the device says it is small: Data Saver, a 2G connection, at most 4 GB of memory (Chromium reports
 * this), or at most 4 processor cores. Apple browsers deliberately under-report cores (iPhones say 2 or 4 whatever
 * the chip), so the core count is not trusted there; their frame times decide instead.
 */
type DeviceNavigator = {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  userAgent?: string;
  platform?: string;
  maxTouchPoints?: number;
  connection?: { saveData?: boolean; effectiveType?: string };
};

export function deviceTier(nav: DeviceNavigator): "lite" | "full" {
  const net = nav.connection || {};
  if (net.saveData || /(^|-)2g$/.test(net.effectiveType || "")) return "lite";
  if (nav.deviceMemory && nav.deviceMemory <= 4) return "lite";
  const apple = /iPhone|iPad|iPod|Macintosh/.test(nav.userAgent || "") || (nav.platform === "MacIntel" && (nav.maxTouchPoints || 0) > 1);
  if (!apple && nav.hardwareConcurrency && nav.hardwareConcurrency <= 4) return "lite";
  return "full";
}

/** Inline in <head>: sets <html data-perf> before anything paints. Never throws. */
export const DEVICE_TIER_SCRIPT = `try{document.documentElement.dataset.perf=(${deviceTier.toString()})(navigator)}catch(e){}`;

/** The tier for this page: the one set before paint, or worked out now if that script did not run. */
export function currentTier(): "lite" | "full" {
  const set = document.documentElement.dataset.perf;
  return set === "lite" || set === "full" ? set : deviceTier(navigator as DeviceNavigator);
}
