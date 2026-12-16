# Windows release: Microsoft Store and direct download

## You provide

- A **Microsoft Partner Center** developer account (one-time fee for individuals; free for some companies).
- For the direct-download `.exe` only: a **code-signing certificate** (OV/EV from a certificate authority, or
  Azure Trusted Signing). Without one, Windows SmartScreen warns people who download it. The Store package
  needs no certificate of yours: Microsoft signs it.

## One-time setup

1. In Partner Center reserve the name **ShotHut**, then open *Product identity* and copy:
   - Package/Identity/Name → `ids.windowsIdentityName` in `platforms/shared/app.config.json`
   - Package/Identity/Publisher (`CN=...`) → `ids.windowsPublisher`
   (or set `WINDOWS_IDENTITY_NAME` / `WINDOWS_PUBLISHER`).
2. `npm run desktop:install` (once per machine).

## Each release

```
$env:SHOTHUT_APP_URL="https://your-domain"
# set "version" in platforms/desktop/package.json (e.g. 1.0.1)
npm run desktop:build:win
```

Output in `dist/windows/`:

- `ShotHut-<version>-x64.appx` and `-arm64.appx` → upload in Partner Center (Packages).
- `ShotHut-Setup-<version>-x64.exe` (and arm64) → offer on your website. Signed when `WIN_CSC_LINK` and
  `WIN_CSC_KEY_PASSWORD` are set.

Built and checked on this repo's Windows PC: both packages are produced, and the app launches and loads the site.

## Store listing

Category: Photo & video. Capabilities declared: Internet, Webcam (QR scanner, AR albums, selfie search).
Tile images are in `build/appx/` (made by `npm run icons`).
