# Selfie-only guest galleries

New events default to **Guests see only their selfie matches**. Existing events retain unrestricted access. In Event settings, switch the restriction off to allow all photos with optional selfie search. Face search must remain enabled while access is restricted.

Guests receive a signed, HttpOnly, event-specific cookie only after a successful selfie match. It lasts 12 hours. The server filters photos by that matched person; client-supplied person IDs never grant access. Hidden/deleted people lose access. People browsing, timelines, burst browsing, selection sharing and the unfiltered live feed are unavailable to restricted guests. Use Refresh to retrieve newly indexed matches. Unmatched guests see no photo list; model failures never fall back to the full gallery.

## Cloud deployment prerequisite

The original application used publicly readable R2 event URLs. API checks alone cannot protect an object that is still public at its origin.

1. Apply migration `20261216000700_guest_selfie_access.sql`. It moves application photo/avatar links to `/api/event-media/...`, preserving storage keys and files.
2. At every public storage endpoint (custom domain, CDN and R2 development URL), block direct requests to `tenants/*/events/*`. Disable alternate public bucket endpoints. A CDN rule alone is insufficient if the R2 origin is still public. A private bucket with an allowlisted public-media worker can expose non-event album/branding assets while keeping event files private. Server S3 credentials must retain access.
3. Purge previously cached event files from the CDN. Files already downloaded or cached by a guest cannot be recalled.
4. Verify known event thumbnail, original and avatar URLs are inaccessible directly, while application media endpoints still work for authorized users and public album/branding assets still load.
5. Set `GUEST_ACCESS_SECRET` to a stable random secret of at least 32 characters (or use an equally strong `SECRET_BOX_KEY`), then set `EVENT_MEDIA_PRIVATE=true` only after the storage checks pass.

Cloud creation/enabling of selfie-only access is blocked without these prerequisites. Local media is protected directly by the app, including old local-media URLs. The flag is an operator assertion, not an automated audit of the bucket.

Face matching is probabilistic and an uploaded selfie is not identity or liveness verification. A photo containing multiple people can appear for each matched person. Do not use this feature as proof of identity or as authorization for highly sensitive documents.
