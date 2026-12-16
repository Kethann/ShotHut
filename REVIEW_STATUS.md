# Independent review — 2026-12-16

## Latest payment and download review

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

Live updates selected the newest 100 photos and advanced past any older backlog. Reconnecting guests could permanently miss photos after large bursts. `lib/live.ts` now selects the next ascending batch and returns it newest-first; the stream drains full batches immediately.

`scripts/check-live-stream.mjs` exercises the actual query against disposable Postgres and the actual SSE handler. It verifies reconnecting through 250 photos with tied timestamps, no missing or duplicate IDs, download restrictions and subscription cleanup. It runs through `npm run test:logic`, which CI already executes.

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

`scripts/seed-smoke.mjs` populates only the stopped, previously initialized isolated review runtime with an event, three real JPEG files and a draft album. It refuses to run while that database's server process is alive.

Final verification uses an independent source/build snapshot at `.local-data/qa-build` because concurrent work changed the shared `.next` directory during a build. It uses the isolated test database; no production data or external payment provider is involved.

## Upload, camera and album workflow corrections

- Upload completion is idempotent under the tenant database lock. Concurrent requests and retries return the original asset without counting storage twice, including retries after uploads become locked. Migration `20261216000600_idempotent_media_completion.sql` must also be applied to cloud deployments.
- Completion validates actual stored size against the asset type limit. A database connection failure no longer deletes potentially committed media; retry can recover it. Uncommitted objects retained after uncertain failures may need later orphan cleanup.
- Upload cancellation now reaches presign and completion requests as well as the file transfer. Transfer abort listeners are removed on success, failure and cancellation.
- Device-token requests reject null, arrays and primitive JSON bodies. Legacy six-digit camera pairing checks workspace write restrictions and shares the event lock and camera limit used by the newer sync flow.
- Album details and expiry changes are validated before writing and committed in one transaction, preventing partial saves.
- Restoring an archived published 360-degree tour preserves its published status; an unpublished panorama remains a draft.

Verification commands: `npm run build` in the isolated snapshot; `npm run lint`, `npm run test:logic`, `npm run db:check`, `node scripts/check-workflows.mjs`, and `npm run smoke`. The workflow and smoke commands targeted the isolated production server on port 3100. Reviewed implementation files matched the source snapshot used for the build.
