# The VPS: camera sync and the AI filter

The website runs on Cloudflare (`shothut.pages.dev` → the `shothut` Worker). Code goes to GitHub. **Nobody deploys
to this server.** It updates itself from GitHub (see "Updates" below).

The Hostinger VPS (`srv1215714.hstgr.cloud`, 194.238.16.176) does only what a Cloudflare Worker can't:

- **Camera sync:** the FTP bridge receives photos from cameras at events, anywhere, on port 2121.
- **AI filter:** the photo indexer finds faces, groups people and sorts photos (best, blurry, eyes closed,
  duplicates…). It works through the queue in the database, so photos uploaded through the website are sorted too.
- **Daily jobs:** plan expiry and reminders (cron).
- **Four heavy requests** that need the face model or image processing: selfie search, watermarked downloads, share
  ZIPs and event backups. The Pages project sends only these here (`VPS_ROUTES` in
  `deploy/cloudflare-pages/public/_worker.js`). If the VPS is down, they go to the Worker and the rest of the site is
  unaffected.

```
visitor → shothut.pages.dev (Pages) → "shothut" Worker (the website)
                                   └─ selfie / download / zip / backup ──X-ShotHut-Proxy──▶ Caddy :443 → web:3000
camera  → 194.238.16.176:2121 (FTP) → ftp bridge → web:3000 → R2 + database queue → indexer (AI filter)
```

## Updates (automatic)

`shothut-update.timer` runs `update.sh` every 5 minutes. When `main` has a new commit **and** the GitHub CI workflow
passed for it, the server builds the new images at low priority (the old containers keep running), applies waiting
database migrations, and swaps the containers in a few seconds. A commit that fails to build or migrate is skipped
and the previous version keeps running.

```sh
systemctl list-timers shothut-update.timer     # next check
journalctl -u shothut-update -n 50             # what the last updates did
cat /opt/shothut/.deployed                     # commit running now
```

## Files on the server (`/opt/shothut`)

- A git checkout of this repo (public, no token needed), moved to each passing commit by `update.sh`.
- `.env.production`: the cloud settings (Supabase, R2, secrets) plus the values below. Git-ignored; never commit it.
- `.deployed` / `.failed`: the commit running now, and the last commit that failed to update.

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL`, `APP_URL` | `https://shothut.pages.dev` |
| `NEXT_PUBLIC_ROOT_DOMAIN`, `PUBLIC_SITE` | `shothut.pages.dev` |
| `VPS_HOST` | `srv1215714.hstgr.cloud` (Caddy gets its certificate for this name) |
| `PROXY_SECRET` | random; the same value is a secret in the Pages project |
| `FTP_PUBLIC_HOST`, `FTP_PASV_URL` | `194.238.16.176` |
| `FTP_PORT`, `FTP_PASV_MIN`, `FTP_PASV_MAX` | `2121`, `30000`, `30100` |

Firewall (ufw): 22, 80, 443, 2121 and 30000–30100 are open. There is 4 GB of swap, because the build needs more than
the 4 GB of memory.

## One-time setup (already done; only for a new server)

```sh
git clone https://github.com/Kethann/ShotHut.git /opt/shothut
# put .env.production in /opt/shothut
cp /opt/shothut/deploy/vps/shothut-update.service /opt/shothut/deploy/vps/shothut-update.timer /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now shothut-update.timer
systemctl start shothut-update     # first build now instead of in 5 minutes
```

## Pages project

Deploy from a copy of `deploy/cloudflare-pages` outside the repo (inside it, wrangler picks up the root
`wrangler.jsonc`):

```sh
npx wrangler pages secret put PROXY_SECRET --project-name shothut   # same value as on the VPS
npx wrangler pages deploy --project-name shothut --branch main
```
