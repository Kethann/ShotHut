# Apple App Store release (iPhone and iPad)

## You provide

- An **Apple Developer Program** membership (yearly fee, paid by you at developer.apple.com).
- A **Mac** with Xcode (current version) and CocoaPods (`brew install cocoapods`). iOS apps can't be built on Windows.
- The live site's `https://` address.

## One-time setup (on the Mac)

1. Clone the repo, `npm ci`.
2. Edit `platforms/ios/App/Config.xcconfig`: `SHOTHUT_APP_HOST` (your domain, no https://), and
   `DEVELOPMENT_TEAM` (your 10-character Team ID).
3. On developer.apple.com create the App ID `com.shothut.app` with the **Associated Domains** capability.
4. In App Store Connect create the app with that bundle id.
5. On the server set `APPLE_TEAM_ID` (and `IOS_BUNDLE_ID` if you changed it) so Universal Links work.

## Each release

```
export SHOTHUT_APP_URL=https://your-domain
npm run ios:sync:release
cd platforms/ios/App && pod install && cd -
npm run ios:open
```

In Xcode: raise **CURRENT_PROJECT_VERSION** (and MARKETING_VERSION when it changes) in `Config.xcconfig`,
choose *Any iOS Device*, then **Product → Archive → Distribute App → App Store Connect**.

## App Review notes

- The app opens the studio's live service. Give reviewers a test studio login (email + password) and a
  sample gallery link in App Review Information.
- Apple rejects apps that are only a website (guideline 4.2). ShotHut's app adds a camera QR scanner, AR
  albums, saving to Photos through the share sheet, and Universal Links; mention these in the review notes.
- Payments in the app are for a business service used outside the app (studio storage plans). If review asks,
  the plan purchase can be hidden in the iOS app and kept on the website.
- Privacy labels: describe the website's data use (accounts, photos, face templates for selfie search).
