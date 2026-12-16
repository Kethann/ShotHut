# Event controls and plan limits

Each event receives the camera allowance from its studio's plan. A two-camera plan permits two paired cameras on each event; other plans can specify three, four, or another allowance in the plan editor. All pairing methods count together: camera-app pairing, direct FTP and phone bridges. An offline camera still occupies a slot until it is disconnected or its sync expires. Saved camera models in studio settings are shortcuts and do not use slots.

When an event is full, disconnect one of its cameras before pairing a replacement, or schedule an upgrade that takes effect after payment at the next renewal. Disconnecting revokes its access token, sync code and FTP login. Existing photos remain. Camera counts and quota checks use the server and database; disabling a button is not the enforcement boundary. Both pairing paths serialize quota decisions under database locks.

Storage is shared across the studio's events and albums. The existing billing quota includes the purchased plan, paid add-ons and any administrator adjustment. Upload completion enforces that quota in the database. The event page displays both its own usage and the studio storage meter, with a link to manage the plan and storage.

Open an event and choose **Edit event** to change its name, hosts, date or venue. Empty optional fields clear their previous values; invalid calendar dates cannot be saved. Editing preserves the event's gallery URL and printed QR. Guest visibility, downloads, watermarks, pause/resume and expiry remain in **Settings**.

## Deployment

Apply `20261216000800_camera_slot_enforcement.sql` before running the updated server. Local mode applies it automatically after restarting the app. It adds camera/media lookup indexes and enforces event and studio availability when creating a camera sync. No production database or cloud infrastructure was changed by this review.

The older shared event FTP login is no longer accepted: it could be used by an unlimited number of uncounted cameras. Cameras using that login need to be paired through **Connect camera** and configured with their individual FTP credentials. Existing individually paired cameras continue to work.

The guest privacy switch is independent of these quotas. See [private galleries](private-galleries.md) for the storage-origin requirements before enabling selfie-only access in the cloud.

## Verification boundaries

Regression checks use disposable PostgreSQL through PGlite and run the actual event actions, pairing helper, FTP-auth route and upload route. They cover per-event isolation, two/three/four-camera plans, replacement, expired syncs, blocked uploads, valid event editing and tenant ownership. They do not certify physical camera compatibility or real-device visual behavior.
