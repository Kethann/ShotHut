# ShotHut at shothut.pages.dev

`https://shothut.pages.dev` is a small Cloudflare Pages project (this folder). It gives the app its pages.dev
address and passes every request to the app itself, the `shothut` Worker in the same Cloudflare account (built from
the repo root with OpenNext, see `wrangler.jsonc`). The phone app is separate.

## Deploy

App (repo root):

```
npm run cf:deploy
```

Server secrets live on the Worker, never in the repo: `npx wrangler secret bulk <file.json> --name shothut` with
SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL (session pooler, port 5432), R2_ACCOUNT_ID, R2_ACCESS_KEY_ID,
R2_SECRET_ACCESS_KEY, R2_BUCKET, SECRET_BOX_KEY, CRON_SECRET, BRIDGE_SECRET, GUEST_ACCESS_SECRET, APP_URL.
`NEXT_PUBLIC_*` values are built in: `.env.production.local` sets the site address to `https://shothut.pages.dev`.

Address (this folder, only when `_worker.js` or `wrangler.toml` change):

```
npx wrangler pages deploy --branch main
```

## What doesn't run on Cloudflare Workers

Workers can't load native programs, so these fail there: event photo processing and watermarks (sharp), selfie
search and face indexing (onnxruntime). Everything else works. To run those too, host the app on a server (the VPS,
with the Docker image) and point this project at it: remove the `[[services]]` block from `wrangler.toml` and set
`ORIGIN_URL` (the server's host name, port 80, 8080 or 443) in the Pages project's settings.

## Test logins

`node --experimental-strip-types --no-warnings scripts/seed-cloud-test-accounts.mjs` creates them (add `--remove`
to delete them). The sign-in page lists them while the Worker variable `SHOW_TEST_ACCOUNTS` is `"1"`.
