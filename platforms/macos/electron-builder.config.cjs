// ShotHut for macOS: a notarized .dmg for direct download, and a .pkg for the Mac App Store.
//   npm run desktop:build:mac   (dmg + zip)      npm run desktop:build:mas   (Mac App Store)
// Both must be built on a Mac. See platforms/macos/RELEASE.md for certificates and profiles.
const path = require("node:path");
const shared = require("../shared/config.cjs");

const here = __dirname;
const desktop = path.join(here, "..", "desktop");

/** @type {import("electron-builder").Configuration} */
module.exports = {
  appId: shared.ids.macos,
  productName: shared.name,
  copyright: `Copyright © ${new Date().getFullYear()} ${shared.publisher}`,
  directories: { app: desktop, output: path.join(here, "..", "..", "dist", "macos"), buildResources: path.join(here, "build") },
  files: ["main.cjs", "preload.cjs", "app.json", "offline/**", "assets/**", "package.json"],
  asar: true,
  protocols: [{ name: shared.name, schemes: [shared.urlScheme] }],
  mac: {
    category: "public.app-category.photography",
    icon: path.join(here, "build", "icon.png"),
    target: [
      { target: "dmg", arch: ["universal"] },
      { target: "zip", arch: ["universal"] },
    ],
    minimumSystemVersion: "12.0",
    darkModeSupport: true,
    hardenedRuntime: true,
    gatekeeperAssess: false,
    entitlements: path.join(here, "entitlements.mac.plist"),
    entitlementsInherit: path.join(here, "entitlements.mac.inherit.plist"),
    // Notarization: set APPLE_API_KEY, APPLE_API_KEY_ID and APPLE_API_ISSUER (App Store Connect API key),
    // or APPLE_ID, APPLE_APP_SPECIFIC_PASSWORD and APPLE_TEAM_ID. Signing: CSC_LINK + CSC_KEY_PASSWORD
    // (a "Developer ID Application" certificate), or the certificate in the build Mac's keychain.
    notarize: Boolean(process.env.APPLE_API_KEY || process.env.APPLE_ID),
    extendInfo: {
      NSCameraUsageDescription:
        "ShotHut uses the camera to scan album and event QR codes, play AR albums and find your photos with a selfie.",
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  dmg: {
    title: "${productName} ${version}",
    artifactName: "ShotHut-${version}-mac.${ext}",
    contents: [
      { x: 150, y: 190, type: "file" },
      { x: 390, y: 190, type: "link", path: "/Applications" },
    ],
  },
  mas: {
    // Mac App Store: sandboxed, signed with "Apple Distribution" + "Mac Installer Distribution" certificates.
    hardenedRuntime: false,
    entitlements: path.join(here, "entitlements.mas.plist"),
    entitlementsInherit: path.join(here, "entitlements.mas.inherit.plist"),
    // Download from developer.apple.com (Profiles → Mac App Store) and point to it here or with the env var.
    provisioningProfile: process.env.MAS_PROVISIONING_PROFILE || path.join(here, "embedded.provisionprofile"),
    artifactName: "ShotHut-${version}-mas.${ext}",
  },
};
