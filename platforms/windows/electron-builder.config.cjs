// ShotHut for Windows: Microsoft Store package (.appx) and an installer for direct download (.exe).
//   npm run desktop:build:win        (from the repo root; see platforms/windows/RELEASE.md)
const path = require("node:path");
const shared = require("../shared/config.cjs");

const here = __dirname;
const desktop = path.join(here, "..", "desktop");

/** @type {import("electron-builder").Configuration} */
module.exports = {
  // Also the Windows AppUserModelID (taskbar grouping, notifications).
  appId: shared.ids.macos,
  productName: shared.name,
  copyright: `Copyright © ${new Date().getFullYear()} ${shared.publisher}`,
  directories: { app: desktop, output: path.join(here, "..", "..", "dist", "windows"), buildResources: path.join(here, "build") },
  files: ["main.cjs", "preload.cjs", "app.json", "offline/**", "assets/**", "package.json"],
  asar: true,
  protocols: [{ name: shared.name, schemes: [shared.urlScheme] }],
  win: {
    target: [
      { target: "nsis", arch: ["x64", "arm64"] },
      { target: "appx", arch: ["x64", "arm64"] },
    ],
    icon: path.join(here, "build", "icon.ico"),
    // Code signing for the .exe: set WIN_CSC_LINK (a .pfx file or base64) and WIN_CSC_KEY_PASSWORD, or use
    // Azure Trusted Signing. The Store signs the .appx itself, so it needs no certificate of yours.
    signtoolOptions: { publisherName: shared.publisher },
  },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: shared.name,
    artifactName: "ShotHut-Setup-${version}-${arch}.${ext}",
    installerIcon: path.join(here, "build", "icon.ico"),
    deleteAppDataOnUninstall: false,
  },
  appx: {
    // These three must match the app's identity in Microsoft Partner Center (Product identity page).
    identityName: shared.ids.windowsIdentityName,
    publisher: shared.ids.windowsPublisher,
    publisherDisplayName: shared.publisher,
    displayName: shared.name,
    applicationId: "ShotHut",
    backgroundColor: shared.colors.background,
    languages: ["en-US", "en-IN"],
    showNameOnTiles: true,
    // internetClient is always added; webcam is for the QR scanner, AR albums and selfie search.
    capabilities: ["internetClient", "webcam"],
    artifactName: "ShotHut-${version}-${arch}.${ext}",
  },
};
