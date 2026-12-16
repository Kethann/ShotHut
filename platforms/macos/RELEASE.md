# macOS release: Mac App Store and direct download

## You provide

- An **Apple Developer Program** membership (the same one as iOS).
- A **Mac** with Xcode command-line tools. macOS apps must be signed and built on a Mac.
- Certificates (create in Xcode → Settings → Accounts → Manage Certificates, or on developer.apple.com):
  - Direct download (`.dmg`): **Developer ID Application**.
  - Mac App Store: **Apple Distribution** and **Mac Installer Distribution**, plus a **Mac App Store
    provisioning profile** for `com.shothut.desktop` saved as `platforms/macos/embedded.provisionprofile`
    (git-ignored) or pointed to by `MAS_PROVISIONING_PROFILE`.
- For notarizing the `.dmg`: an **App Store Connect API key** (`APPLE_API_KEY` path, `APPLE_API_KEY_ID`,
  `APPLE_API_ISSUER`) or `APPLE_ID` + `APPLE_APP_SPECIFIC_PASSWORD` + `APPLE_TEAM_ID`.

## Each release (on the Mac)

```
npm ci && npm run desktop:install
export SHOTHUT_APP_URL=https://your-domain
# set "version" in platforms/desktop/package.json
npm run desktop:build:mac     # dist/macos/ShotHut-<version>-mac.dmg (notarized) and .zip
npm run desktop:build:mas     # dist/macos/ShotHut-<version>-mas.pkg → upload with Transporter
```

The builds are universal (Apple silicon and Intel), macOS 12 or later.

## Notes

- The camera prompt text comes from `NSCameraUsageDescription` in `electron-builder.config.cjs`.
- The Mac App Store build is sandboxed (`entitlements.mas.plist`): network, camera, and the Downloads folder.
- Not built or tested yet: this repo's machine is Windows. The configuration follows electron-builder's
  documented Mac App Store and notarization setup; expect to confirm it on the first Mac build.
