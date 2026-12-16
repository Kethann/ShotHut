// Reads platforms/shared/app.config.json with environment overrides. Used by capacitor.config.ts and the
// desktop build. Kept dependency-free CommonJS so Electron, Node scripts and TypeScript can all load it.
const fs = require("node:fs");
const path = require("node:path");

const file = JSON.parse(fs.readFileSync(path.join(__dirname, "app.config.json"), "utf8"));
const env = process.env;

function trimUrl(u) {
  return (u || "").trim().replace(/\/+$/, "");
}

/**
 * The site the apps open. Release builds must set SHOTHUT_APP_URL (or app.config.json "appUrl" or
 * NEXT_PUBLIC_SITE_URL); development falls back to devUrl.
 */
function appUrl({ release = false } = {}) {
  const url = trimUrl(env.SHOTHUT_APP_URL || env.CAP_SERVER_URL || file.appUrl || env.NEXT_PUBLIC_SITE_URL);
  if (url) {
    const u = new URL(url);
    if (release && u.protocol !== "https:") throw new Error(`Release apps must load an https:// site, not ${url}`);
    return url;
  }
  if (release) {
    throw new Error("Set SHOTHUT_APP_URL (or appUrl in platforms/shared/app.config.json) to your live site, e.g. https://shothut.in");
  }
  return trimUrl(file.devUrl);
}

module.exports = {
  name: file.name,
  description: file.description,
  publisher: file.publisher,
  urlScheme: file.urlScheme,
  colors: file.colors,
  ids: {
    android: env.ANDROID_PACKAGE || file.ids.android,
    ios: env.IOS_BUNDLE_ID || file.ids.ios,
    macos: env.MACOS_BUNDLE_ID || file.ids.macos,
    windowsIdentityName: env.WINDOWS_IDENTITY_NAME || file.ids.windowsIdentityName,
    windowsPublisher: env.WINDOWS_PUBLISHER || file.ids.windowsPublisher,
  },
  appUrl,
};
