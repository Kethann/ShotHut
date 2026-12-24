# ShotHut at shothut.pages.dev

`https://shothut.pages.dev` is a small Cloudflare Pages project (this folder). It gives the app its pages.dev
address and passes requests to the app itself, the `shothut` Worker in the same Cloudflare account (built from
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

## What runs on the VPS

Workers can't load native programs, so selfie search (onnxruntime) and watermarked downloads, share ZIPs and event
backups (sharp) can't run there. `_worker.js` sends only those four requests to the VPS (`ORIGIN_URL`, see
`deploy/vps/README.md`); everything else, including photo uploads (Cloudflare Images makes the previews), stays on
the Worker. Without `ORIGIN_URL`, or while the VPS is down, every request goes to the Worker.

## Test logins

`node --experimental-strip-types --no-warnings scripts/tools/seed-cloud-test-accounts.mjs` creates them (add `--remove`
to delete them). The sign-in page lists them while the Worker variable `SHOW_TEST_ACCOUNTS` is `"1"`.
