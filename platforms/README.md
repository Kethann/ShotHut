# ShotHut store apps

Four apps, one per store, each in its own folder. All four open the live ShotHut site, so accounts, plans,
photos, albums and permissions are the same everywhere, and a web deploy updates every app at once. No
server code, database access or secret is inside any app; sign-in is the site's own secure session cookie.

| Store | Folder | What you upload | Release guide |
| --- | --- | --- | --- |
| Google Play | [`android/`](android) | `.aab` | [android/RELEASE.md](android/RELEASE.md) |
| Apple App Store (iPhone, iPad) | [`ios/`](ios) | archive from Xcode | [ios/RELEASE.md](ios/RELEASE.md) |
| Microsoft Store (and direct download) | [`windows/`](windows) | `.appx` (Store), `.exe` (website) | [windows/RELEASE.md](windows/RELEASE.md) |
| Mac App Store (and direct download) | [`macos/`](macos) | `.pkg` (Store), `.dmg` (website) | [macos/RELEASE.md](macos/RELEASE.md) |

Shared parts:

- [`shared/`](shared): `app.config.json` (name, store ids, live URL, colours), the icon artwork and generator,
  and the offline page every app shows when there's no connection.
- [`desktop/`](desktop): the Electron app that the Windows and macOS packages are built from.
- [`PROGRESS.md`](PROGRESS.md): what's done, what's verified, and where to resume.

## Before the first store upload

1. Put the live site in `shared/app.config.json` → `"appUrl": "https://your-domain"` (or set `SHOTHUT_APP_URL`).
   Release builds refuse to build without an `https://` address.
2. Confirm the ids in `shared/app.config.json` → `ids`. They can never change after an app is published.
   Defaults: Android and iOS `com.shothut.app`, macOS `com.shothut.desktop`.
3. On the server, set `APPLE_TEAM_ID`, `IOS_BUNDLE_ID`, `ANDROID_PACKAGE` and `ANDROID_SHA256_CERT` so QR and share
   links open in the installed app (`/.well-known/apple-app-site-association` and `assetlinks.json`).

## Commands (from the repo root)

| Command | Does |
| --- | --- |
| `npm run icons` | Redraws every icon and splash for every store from `shared/icon-art.mjs` |
| `npm run mobile:sync` | Copies settings into the Android and iOS projects (development URL) |
| `npm run android:build:debug` | Debug `.apk` for testing on a phone |
| `npm run android:build:release` | Signed `.aab` for Google Play (needs the upload key, see the guide) |
| `npm run android:open` | Opens the project in Android Studio |
| `npm run ios:sync:release` then `npm run ios:open` | Prepares and opens the iOS project in Xcode (on a Mac) |
| `npm run desktop:install` | Installs Electron for the desktop apps (once) |
| `npm run desktop:dev` | Runs the desktop app against your dev server |
| `npm run desktop:build:win` | Windows installer + Microsoft Store package |
| `npm run desktop:build:mac` / `desktop:build:mas` | macOS `.dmg` / Mac App Store package (on a Mac) |

Test on a phone against your dev server: set `SHOTHUT_APP_URL=http://<your-PC's-LAN-IP>:3123`, run
`npm run android:build:debug`, and install `platforms/android/app/build/outputs/apk/debug/app-debug.apk`.

## What works where

| Feature | Android | iPhone / iPad | Windows | macOS |
| --- | --- | --- | --- | --- |
| Sign in, studio tools, plans and payments | Yes | Yes | Yes | Yes |
| Live galleries, selfie search | Yes | Yes | Yes | Yes |
| QR scanner (camera) | Yes | Yes (iOS 14.3+) | Webcam | Webcam |
| AR albums (camera + printed photo) | Yes | Yes (iOS 14.3+) | Works with a webcam, not practical | Same as Windows |
| 360° tours: drag and gyro | Yes | Yes | Drag only | Drag only |
| 360° tours: "Enter VR" (WebXR headsets) | No (app web views have no WebXR) | No | No | No |
| Download a photo | Saved to Downloads/ShotHut | Share sheet → Save Image | Downloads/ShotHut | Downloads/ShotHut |
| Save several photos / share | Share sheet | Share sheet | Downloads each file | Downloads each file |
| QR / share links open the app | App Links (after assetlinks is set) | Universal Links (after team id is set) | `shothut://` links | `shothut://` links |
| Offline | Branded offline page, Try again | Same | Same | Same |
| Install the web app (PWA) prompt | Hidden in the app | Hidden | Shown in browsers only | Same |

"VR" is the only feature the apps can't offer; the site hides the button automatically when it isn't
supported. Everything else runs the same code as the website.
