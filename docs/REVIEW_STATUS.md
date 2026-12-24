# Independent review — 2026-12-16

## AI Sort visual refinement - latest review

- Replaced the overlapping, translucent print animation with a compact photo overview. Empty galleries show a clear next step; pending analysis has a separate status; populated categories use actual thumbnails, immediate counts and direct review buttons.
- Category cards use a wrapping responsive grid, zero-count groups are disabled, broken thumbnails have an icon fallback, and a clear result replaces empty issue cards. Photo totals are not inflated by summing overlapping categories.
- Event-filter requests are cancelled when the selection changes. Loading and retry states prevent showing the previous event's groups under a new filter; polling pauses while the tab is hidden. Rechecking retains the selected event.
- Verification: full TypeScript and ESLint, rendered-component checks for empty/pending/populated/no-issues states, and an isolated production build passed. Browser inventory was empty, so visual/device and interactive browser testing remain unverified. Other agents' concurrent changes are outside this component review.

## Simplified user flows - previous review

- Event creation now asks for one required field and an explicit guest-access choice. Optional fields/settings are collapsed; expiry and download defaults remain visible. The form resets after success and keeps values after failure.
- Event activity, download history and existing-code pairing are expandable. Sharing uses a plain Share gallery label. Guest settings explain automatic saving and prevent an incompatible face-search choice while selfie-only access is enabled.
- Camera setup uses two screens: choose a camera, then connect/test. Direct Wi-Fi settings remain copyable; phone uploads can open directly or use a QR. Manual codes and troubleshooting expand on request. Connection status remains live, with recovery for a removed pairing.
- Billing prioritizes the current plan and next action. Storage details, upgrade comparisons and history are expandable. Renewal selection explains no payment today and labels the future total as an estimate. Payment and storage confirmations are retained. Native purchase restrictions are preserved.
- Selfie matching explains consent before the action buttons. Shared buttons now have explicit keyboard focus indicators; section headings/actions can wrap on narrow screens.
- Verification: TypeScript, full ESLint, full logic/regression suite, final isolated production build, all 89 HTTP smoke checks, and additional rendered-HTML checks for the new labels and closed optional sections passed. All eight reviewed application files matched the tested snapshot. The isolated server was stopped.
- Browser inventory was empty; visual/touch-device usability remains unverified. This change adds no migrations and changes no billing or guest-access enforcement. See docs/simple-workflows.md.


## Plan management and event controls - latest completed review

- Super admins can add custom six/twelve-month plans, edit prices/features/quotas, take plans off sale, and delete cards. The last available plan cannot be removed. Existing subscriptions keep immutable paid terms, including storage and camera allowances.
- Active studios can schedule/cancel a next-renewal plan. Owner and super-admin flows create no charge, ledger entry, date extension or immediate entitlement change. Staff cannot schedule changes. Checkout rejects immediate upgrades and early renewals. Renewal still requires payment; no automatic debit was introduced.
- Checkout retains immutable terms even if the plan is subsequently edited or deleted. Successful renewal clears the scheduled choice; duplicate payment notifications apply only once. See `docs/plan-management.md` and migration `20261216000900_versioned_plan_catalog.sql`.
- Camera allowances apply separately to each event and follow the purchased plan. Both pairing paths read current database terms under locks. Removing a camera frees its slot; old shared event FTP credentials cannot bypass pairing. See `docs/event-controls.md` and migration `20261216000800_camera_slot_enforcement.sql`.
- Event editing preserves links/QR codes, validates real calendar dates and clears optional fields correctly. Event controls/header alignment, loading feedback, pairing errors and upload summaries were refined. Camera setup loads on demand; background refresh pauses while editing.
- Verification passed: full logic/regression suite, dedicated plan lifecycle tests, TypeScript, full ESLint, all 22 database migrations, and the final isolated production build. All 89 HTTP smoke checks passed. Additional production checks verified plan cards, next-renewal wording, and rejected upgrade/early-renewal order requests. Upload completion/retry and camera pairing/token/quota workflows passed again.
- The isolated production server was stopped. Application source was compared with the build snapshot. Concurrent native-wallet visibility, account-deletion and settings changes from the other agent continued after that snapshot; these are not covered by this production-build approval. No other-agent completion/handoff was received.
- Browser inventory was empty. Visual alignment, physical camera operation, native app billing behavior and live gateway payments remain unverified. Cloud migrations/storage configuration were not deployed. Local HTTP response times are test observations, not a production performance guarantee.


## Selfie-only guest access — latest verification

- New galleries default to selfie-only guest access; existing galleries retain their prior unrestricted setting. Event settings can disable the restriction, making selfie search optional.
- A successful selfie match grants a signed, HttpOnly, event-scoped cookie. The server filters photo lists and verifies thumbnails, originals and downloads. People browsing, timelines, bursts, unfiltered streams and photo-share links cannot bypass the restriction. Direct legacy local media links enforce the same checks.
- Event media now uses permission-checked application URLs. Cloud deployment requires protected storage origins and a strong signing secret before private access can be enabled; see `docs/private-galleries.md`. Existing downloaded/browser-cached images cannot be recalled. No cloud infrastructure was changed by this task.
- Production build, TypeScript, full ESLint, all regression suites and all 20 database migrations pass. Added tests for access grants, expiry/tampering, photo isolation, media permissions, settings consistency and successful-match-only grants.
- All 89 public-gallery smoke checks pass against the isolated production build. A second run with the fixture set to restricted confirms no photo data appears in the unmatched HTML and blocks lists, people, timelines, streams, downloads, old image URLs and shared links.
- The isolated fixture was restored and test servers stopped. Actual biometric accuracy, liveness and physical-device visual behavior are not certified by these tests; matching tests use controlled embeddings.

## Earlier payment and download review

- Checkout validates the order, currency and amount before capture, then checks the captured result before fulfilment.
- Webhooks return controlled client errors for malformed signed payloads and use the gateway order as the source of purchase details. Mismatched currency/amount/order data cannot reach fulfilment.
- Billing rejects non-finite, fractional, negative and invalid payment values before database writes. Mock orders use independent random nonces, while retrying one order keeps its deterministic payment ID.
- A failed photo-sharing batch cancels its other downloads and removes the caller's abort listener. Direct-download failures reject correctly and remove temporary links; Download all resets its busy state and shows a retry message.
- Added payment and download regression suites to `test:logic`. These use mocked gateway/browser boundaries; no live payments were captured.
- Latest validation: TypeScript, full ESLint and all logic/regression suites. The production build and 89 HTTP smoke checks below describe the preceding upload/camera review snapshot, before these latest changes.

## Preceding production verification

- All **89 smoke checks pass** against the isolated production runtime, including gallery images/downloads/shares, role and tenant isolation, photo-review validation, malformed uploads and album/asset IDs.
- The final isolated production build passes, including its TypeScript and lint checks.
- Logic, SSE, selfie, upload cancellation/recovery and album-action regression suites pass. All 19 current migrations passed their database checks. Full ESLint passes with zero warnings.
- End-to-end workflow checks pass for malformed device-token requests, actual file upload, concurrent completion and retry, stored file integrity, camera pairing, single-use tokens and the camera plan limit. The workflow removes its uploaded asset and disconnects its test cameras.
- No browser session was available for visual/interactive QA. Published AR tracking, physical camera FTP, native mobile sharing, real model accuracy and live cloud integrations remain unverified. The smoke album fixture is a draft, not a compiled AR album.
- Temporary review servers have been stopped. The other agent's server and original database were left running/unmodified by the isolated smoke tests.

## First-pass verification (historical)

- TypeScript and ESLint passed.
- Logic checks and all 14 database migrations passed, including billing, storage, camera sync and face-data checks.
- Production build passed after the live-stream correction.
- An isolated local runtime passed 52 of 55 smoke checks. The three failures were missing fixture preconditions: the default seed has no event, AR album or public gallery. Existing gallery/photo/AR flows therefore still need runtime verification with fixtures.

## Fixed in this review

Live updates selected the newest 100 photos and advanced past any older backlog. Reconnecting guests could permanently miss photos after large bursts. `backend/events/live.ts` now selects the next ascending batch and returns it newest-first; the stream drains full batches immediately.

`scripts/tests/check-live-stream.mjs` exercises the actual query against disposable Postgres and the actual SSE handler. It verifies reconnecting through 250 photos with tied timestamps, no missing or duplicate IDs, download restrictions and subscription cleanup. It runs through `npm run test:logic`, which CI already executes.

## Handoff / next completion

- Other agent completion messages are not visible in this thread. Supply its completed-step list or a shared handoff location before claiming per-step approval.
- Review newly completed changes and run checks relevant to each change.
- Isolated event/photo/draft-album fixtures and gallery/download/share verification are now complete. Published AR runtime verification still needs a compiled album and camera-capable device.
- Physical camera FTP, mobile sharing, camera tracking and live cloud integrations remain unverified by this review.

The other local server owns the original database lock. This review left that process alone and stopped its own temporary servers. Isolated runtime data is under the ignored `.local-data/review-runtime` directory.

## Deeper review

Additional corrections:

- Gallery streams refresh visibility and download permissions, recover on the next heartbeat after transient read failures, and release subscriptions on aborted requests.
- Photo-review requests reject malformed event IDs and non-integer/out-of-range offsets. Event pages normalize fractional page sizes before querying SQL.
- Photo-review panels reset when their event/category changes, cancel stale requests, report load failures with a retry action, tolerate blocked browser storage, cap selection at 500, and refresh pagination after deletions (including partial failures).
- Selfie requests validate missing/oversized input before invoking face-model availability checks. The UI cancels requests on close/event changes and releases preview object URLs.
- Selfie matching counts distinct photos as independent votes, preventing two weak detections in one photo from producing a false two-photo match. The regression uses the actual route SQL with disposable Postgres/vector data.
- Camera sign-in rechecks sync expiry when issuing its upload token.
- Malformed upload filenames and malformed album/asset UUIDs return client errors instead of database/decoding crashes.
- Smoke requests have timeouts and a bounded startup check. The suite now includes photo-review validation and malformed-link checks.

`scripts/tools/seed-smoke.mjs` populates only the stopped, previously initialized isolated review runtime with an event, three real JPEG files and a draft album. It refuses to run while that database's server process is alive.

Final verification uses an independent source/build snapshot at `.local-data/qa-build` because concurrent work changed the shared `.next` directory during a build. It uses the isolated test database; no production data or external payment provider is involved.

## Upload, camera and album workflow corrections

- Upload completion is idempotent under the tenant database lock. Concurrent requests and retries return the original asset without counting storage twice, including retries after uploads become locked. Migration `20261216000600_idempotent_media_completion.sql` must also be applied to cloud deployments.
- Completion validates actual stored size against the asset type limit. A database connection failure no longer deletes potentially committed media; retry can recover it. Uncommitted objects retained after uncertain failures may need later orphan cleanup.
- Upload cancellation now reaches presign and completion requests as well as the file transfer. Transfer abort listeners are removed on success, failure and cancellation.
- Device-token requests reject null, arrays and primitive JSON bodies. Legacy six-digit camera pairing checks workspace write restrictions and shares the event lock and camera limit used by the newer sync flow.
- Album details and expiry changes are validated before writing and committed in one transaction, preventing partial saves.
- Restoring an archived published 360-degree tour preserves its published status; an unpublished panorama remains a draft.

Verification commands: `npm run build` in the isolated snapshot; `npm run lint`, `npm run test:logic`, `npm run db:check`, `node scripts/tests/check-workflows.mjs`, and `npm run smoke`. The workflow and smoke commands targeted the isolated production server on port 3100. Reviewed implementation files matched the source snapshot used for the build.
