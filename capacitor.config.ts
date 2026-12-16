import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The native apps load the live website (server.url), so every web deploy updates the apps
 * instantly — no store review for content changes. capacitor-shell/ is only the offline fallback.
 * Set CAP_SERVER_URL (or NEXT_PUBLIC_SITE_URL) before `npx cap sync`.
 */
const serverUrl = process.env.CAP_SERVER_URL || process.env.NEXT_PUBLIC_SITE_URL || "https://arliving.app";
const host = new URL(serverUrl).hostname;
const root = process.env.NEXT_PUBLIC_ROOT_DOMAIN || host;

const config: CapacitorConfig = {
  appId: process.env.ANDROID_PACKAGE || "app.arliving.viewer",
  appName: "ShotHut",
  webDir: "capacitor-shell",
  server: {
    url: serverUrl,
    cleartext: serverUrl.startsWith("http://"),
    androidScheme: "https",
    allowNavigation: [host, root, `*.${root}`],
    errorPath: "index.html",
  },
  android: { allowMixedContent: false, webContentsDebuggingEnabled: false },
  ios: { contentInset: "never", limitsNavigationsToAppBoundDomains: false },
};

export default config;
