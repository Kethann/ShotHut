import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The iPhone and Android apps (platforms/ios, platforms/android) load the live website, so every web deploy
 * updates them at once, with no store review for content changes. Name, ids and URL come from
 * platforms/shared/app.config.json (env overrides: SHOTHUT_APP_URL, ANDROID_PACKAGE, IOS_BUNDLE_ID).
 * Release builds: SHOTHUT_RELEASE=1 (https only, no web-view debugging). See platforms/README.md.
 */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const shared = require("./platforms/shared/config.cjs") as typeof import("./platforms/shared/config.cjs");

const release = process.env.SHOTHUT_RELEASE === "1";
const serverUrl = shared.appUrl({ release });
const host = new URL(serverUrl).hostname;
const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN || host;

const config: CapacitorConfig = {
  appId: shared.ids.android,
  appName: shared.name,
  // Shown only when the site can't be reached: a branded "You're offline" page with Try again.
  webDir: "platforms/shared/offline",
  backgroundColor: shared.colors.background,
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
    androidScheme: "https",
    // Studio subdomains stay in the app; any other site opens in the system browser.
    allowNavigation: [...new Set([host, root, `*.${root}`])],
    errorPath: "index.html",
  },
  android: {
    path: "platforms/android",
    allowMixedContent: false,
    webContentsDebuggingEnabled: !release,
    backgroundColor: shared.colors.background,
    // Android 15+ draws apps under the status and navigation bars (Android 16 has no opt-out).
    // "auto" keeps the site clear of them; the bars show the dark window background behind.
    adjustMarginsForEdgeToEdge: "auto",
  },
  ios: {
    path: "platforms/ios",
    scheme: shared.name,
    contentInset: "never",
    backgroundColor: shared.colors.background,
    limitsNavigationsToAppBoundDomains: false,
    webContentsDebuggingEnabled: !release,
  },
};

export default config;
