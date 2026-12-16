# ShotHut on Google Play: submission checklist

Everything Play Console asks for, in order. ✅ = ready in this repo. 🟡 = needs you.
Nothing here gets published until you press the button in Play Console yourself.

## 1. Things only you can provide

| | Item | Where it goes |
|---|---|---|
| 🟡 | **Play developer account** (one-time US$25). Choose **Organisation** if ShotHut is a registered business (needs a free D-U-N-S number). A **Personal** account must first run a closed test with **12 testers for 14 days** before it can publish to everyone. | play.google.com/console |
| 🟡 | **Live site address** (https). The app loads it, and QR links open in the app only on that domain. | `SHOTHUT_APP_URL` when building |
| 🟡 | **Business details**: legal name, address, support email, phone, grievance officer, jurisdiction city. The legal pages show a warning until they're set. | Server env: `NEXT_PUBLIC_COMPANY_*` (see `.env.example`) |
| 🟡 | **Demo studio login for Google's reviewers**: an email and password for a test studio with one sample event. | Play Console → App content → App access |
| 🟡 | **App Links fingerprint**: after the first upload, copy Play Console → Setup → App signing → *App signing key certificate* SHA-256. | Server env `ANDROID_SHA256_CERT` (add the upload key's SHA-256 too, comma-separated) |
| ✅ | **Upload key**: `%USERPROFILE%\ShotHut-keys\` (back that folder up) | Already wired into the build |

## 2. App content (Play Console → Policy → App content)

| | Section | Answer |
|---|---|---|
| 🟡 | Privacy policy | `https://YOUR-DOMAIN/privacy` |
| 🟡 | Delete account URL | `https://YOUR-DOMAIN/delete-account` (in-app: Studio → Settings → "Delete account and data") |
| ✅ | App access | "All or some functionality is restricted": give the demo login from section 1. Guests: "Open any gallery QR"; reviewers can't, so the login matters. |
| ✅ | Ads | **No**, the app contains no ads |
| ✅ | Content rating (IARC questionnaire) | Category: **"All other app types"**. Violence, sexual content, profanity, drugs, gambling: **No**. Users can interact or share content: **Yes** (studios share galleries with guests). Shares location: **No**. Digital purchases: **No** (none inside the app). Expected rating: Everyone / PEGI 3 with "Users interact". |
| ✅ | Target audience | **18 and over** (studios are businesses; guests are event attendees). Not designed for children. |
| ✅ | News app | No |
| ✅ | COVID-19 contact tracing | No |
| ✅ | Data safety | See `data-safety.md` |
| ✅ | Government app | No |
| ✅ | Financial features | None |
| ✅ | Health | None |
| ✅ | Photo and video permissions | Not needed: the app requests no READ_MEDIA_* permission (photos are chosen through the system file picker). |

## 3. Store listing

See `listing.md`. Icon and feature graphic are ready; **screenshots** must come from the release app
once the site is live (Play requires at least 2).

## 4. The app file

| | Item | Status |
|---|---|---|
| ✅ | Signed `.aab`, target **Android 16 (API 36)**, min Android 6 | Built and verified on 2026-12-16 with a placeholder address |
| 🟡 | Rebuild with the live address before uploading | `SHOTHUT_APP_URL=https://YOUR-DOMAIN npm run android:build:release` |
| ✅ | Version | versionCode 1 / 1.0.0; raise `SHOTHUT_VERSION_CODE` for every later upload |
| ✅ | Play App Signing | Accept Google's default when asked (Google keeps the app key; you keep the upload key) |

## 5. Policy points already handled in the code

- **Payments:** plans and storage can't be bought inside the phone apps (Play requires Google Play
  Billing for in-app digital purchases and forbids pointing users to other ways to pay). Studios buy on
  the website. Don't add "buy on our website" links inside the app.
- **Account deletion:** public page `/delete-account`, linked in the app's Settings and every legal footer.
- **Backups off** for the signed-in session; **web debugging off** in release builds; **https only**.
- **Camera** is asked for only when a feature needs it, and isn't required to install the app.
- **Open-source licences:** all components allow commercial use; notices are at `/licenses`. Face search
  uses YuNet (MIT) and AuraFace (Apache-2.0), not InsightFace's non-commercial models.

## 6. Release order

1. Internal testing track → install on your own phone from Play and test: QR scan, selfie search,
   download, share, AR album, studio sign-in, back button, offline page.
2. Closed testing (12+ testers, 14 days) if you have a personal developer account.
3. Production. Start with a staged rollout (e.g. 20%).
