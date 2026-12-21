# The VPS behind shothut.pages.dev

The Hostinger VPS (`srv1215714.hstgr.cloud`, 194.238.16.176) runs the full app. That includes what Cloudflare Workers
can't run: face search, watermarked downloads, the photo indexer, the camera FTP bridge and the daily jobs.
Visitors still use **https://shothut.pages.dev**. The Pages project (`deploy/cloudflare-pages`) forwards each request here.
If the VPS can't be reached, the Pages project uses the `shothut` Worker instead.

```
visitor → shothut.pages.dev (Pages) ──X-ShotHut-Proxy──▶ Caddy :443 on the VPS → web:3000 (site + indexer)
                                  └─ VPS down ─▶ "shothut" Worker (same database and storage)
camera  → 194.238.16.176:2121 (FTP) → ftp bridge → web:3000
```

## Files on the server (`/opt/shothut`)

- The code, copied from this repo.
- `.env.production`: the cloud settings (Supabase, R2, secrets) plus the values below. Never commit it.

| Name | Value |
| --- | --- |
| `NEXT_PUBLIC_SITE_URL`, `APP_URL` | `https://shothut.pages.dev` |
| `NEXT_PUBLIC_ROOT_DOMAIN`, `PUBLIC_SITE` | `shothut.pages.dev` |
| `VPS_HOST` | `srv1215714.hstgr.cloud` (Caddy gets its certificate for this name) |
| `PROXY_SECRET` | random; the same value is a secret in the Pages project |
| `FTP_PUBLIC_HOST`, `FTP_PASV_URL` | `194.238.16.176` |
| `FTP_PORT`, `FTP_PASV_MIN`, `FTP_PASV_MAX` | `2121`, `30000`, `30100` |

## Start or update

```sh
cd /opt/shothut
docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml up -d --build
docker compose -f docker-compose.yml -f deploy/vps/docker-compose.vps.yml logs -f web
```

Firewall (ufw): 22, 80, 443, 2121 and 30000–30100 are open. There is 4 GB of swap, because the build needs more than
the 4 GB of memory.

## Pages project

```sh
cd deploy/cloudflare-pages
npx wrangler pages secret put PROXY_SECRET --project-name shothut   # same value as on the VPS
npx wrangler pages deploy --project-name shothut --branch main
```
