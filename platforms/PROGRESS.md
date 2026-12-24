# Native apps: shared progress

Shared by everyone (people and agents) working on the store apps. Add a dated line under "Log" when you
change something in `platforms/`, and mark a stage done only when it has been built or checked as stated.

## How the apps work

All four apps are thin native shells around the hosted ShotHut site. They load the production URL, so
accounts, plans, photos, albums and permissions are exactly the ones on the web, and every web deploy
updates the apps without a store review. No server code, database access or secret is in any app.

| Store | Folder | Built with | Package |
| --- | --- | --- | --- |
| Google Play | `platforms/android` | Capacitor 7 (Android Studio project) | `.aab` |
| Apple App Store (iPhone, iPad) | `platforms/ios` | Capacitor 7 (Xcode project) | `.ipa` via Xcode archive |
| Microsoft Store and direct download | `platforms/windows` | Electron + electron-builder | `.appx` (Store), `.exe` installer |
| Mac App Store and direct download | `platforms/macos` | Electron + electron-builder | `.pkg` (Store), `.dmg` (notarized) |

Shared pieces: `platforms/shared` (app name, ids, URL, icon source, icon generator) and
`platforms/desktop` (the Electron app both desktop packages are made from).

## Stages

- [x] 1. Inspect and plan
- [x] 2. Shared foundation (config, icons, web changes for in-app downloads and sharing, deep links)
- [x] 3. Mobile apps (Android, iOS): Android debug APK built here; iOS project prepared, needs a Mac to build
- [x] 4. Desktop apps (Windows, macOS): Windows .exe + .appx built and launched here; macOS config ready, needs a Mac
- [ ] 5. Test, workflows, documentation

## Log

- 2026-12-16: Inspected. Existing: `capacitor.config.ts` (remote URL, no native projects generated yet),
  `frontend/components/platform/native-bridge.tsx` (deep links, Android back), `frontend/browser/native/recent.ts`, offline page in
  `capacitor-shell/`. Gaps found: no native projects; old `app.arliving.viewer` ids; iOS universal links miss
  `/e`, `/s`, `/d` QR paths; downloads and the share sheet don't work inside Android/iOS web views without
  native help; no desktop app. This machine (Windows) can build Android and Windows; iOS and macOS need a Mac.

## Resume here (kept current; read this first if the work was interrupted)

Current stage: 5, commands, docs, workflows, checks.
Done in stage 4: platforms/desktop (main.cjs: sandboxed window, our-host-only navigation, camera-only
permissions, downloads → Downloads/ShotHut with progress + notification, offline page, shothut:// links,
menus, window size memory; preload.cjs exposes window.shothutDesktop; prepare.cjs writes app.json +
offline copy). platforms/windows/electron-builder.config.cjs (nsis + appx, x64 + arm64) and icon.ico;
platforms/macos/electron-builder.config.cjs (dmg + zip universal, notarize; mas) + 4 entitlement files.
Built here: dist/windows/ShotHut-Setup-1.0.0-x64.exe and ShotHut-1.0.0-x64.appx; the unpacked app was
launched and loaded the site. Electron's binary needed node node_modules/electron/install.js after npm install.
Stage 5 status (2026-12-16): steps 1-3 done (root scripts, README + 4 RELEASE.md files, apps.yml).
Checks passed: tsc, lint, test:logic, db:check. NOT yet verified: production `next build`.
The last attempt crashed Claude Code (exit 3221226505 = 0xC0000409) because the PC had under 1 GB free RAM.
Android Play release (2026-12-16, user: "first build the Android Play Store app", iOS/macOS later):
- Upload key created at %USERPROFILE%\ShotHut-keys\ (outside git); keystore.properties points at it.
- targetSdk/compileSdk 36 (Play rule since 31 Aug 2026); Android 36 SDK installed by hand (checksum ok).
- adjustMarginsForEdgeToEdge "auto"; themed (monochrome) icon; storage permission asked on Android 6-9.
- Signed app-release.aab built and verified (placeholder https://shothut.invalid; rebuild with the live URL).
- Lint: 0 errors. Store pack: platforms/android/store/ (CHECKLIST.md, data-safety.md, listing.md).
- Legal: /delete-account page (+ Settings link, footer); buying hidden inside the phone apps (Play Billing
  rule); .well-known routes now force-dynamic; licences checked (all commercial-OK).
- Waiting on the user: live URL, NEXT_PUBLIC_COMPANY_* details, Play account, demo login, screenshots.
Studio features (2026-12-16, user request; studio-only):
- "Back up all" on the event page: /api/events/[id]/backup, layouts moments (AI: keepers + Review folder) /
  people / date, photo-index.csv + README, ~2 GB parts frozen by ?asof. shared/backup-plan.ts, backend/storage/zip.ts
  (folders, per-file dates, ZIP64). Tests: scripts/tests/check-backup.mjs (in test:logic).
- Upload asks "Sort with AI?" (remember per event on device); "as they are" → index_status 'skipped'
  (migration 20261216001000); "Sort N with AI" re-queues. Upload a folder, drag and drop, one retry.
- Checked: tsc, lint, test:logic, db:check. NOT yet clicked through in a browser.
Remaining:
1. Run `next build` in the scratch copy only when free RAM > ~2 GB (stop Gradle daemons first:
   platforms/android> gradlew --stop). Never run Gradle and next build at the same time on this PC.
2. Final report: built vs device-tested per platform (see table above).
