# Going live: what to buy, how to run it, how to update safely

## What to buy

ShotHut has four parts. Hostinger can run only one of them well, so the others come from services built for that job.

| Part | Use | Why this one | Cost model |
| --- | --- | --- | --- |
| Server (the app itself) | **Hostinger VPS**, KVM 4 (4 vCPU, 16 GB RAM) recommended, KVM 2 (8 GB) minimum | Runs the web app, the photo indexer, the camera FTP bridge and the tunnel. Needs no big disk: photos never live here. | Fixed monthly |
| Database and logins | **Supabase Pro** | The app's sign-in, accounts and all records run on Supabase. Daily backups and point-in-time restore are included on Pro. The free tier pauses after a week without visits, so it can't host a live site. | Fixed monthly, plus usage above the included amounts |
| Photo and video storage | **Cloudflare R2** | Pay only for what is stored (about $0.015 per GB a month), and nothing for downloads. Your plan prices are calculated from this rate. A Hostinger VPS disk is a fixed size (100–400 GB): a few studios on 1–2 TB plans would fill it. | Pay as you go |
| Domain and HTTPS | Buy the domain anywhere (Hostinger is fine), then point its nameservers to **Cloudflare** (free plan) | R2's public file address and the Cloudflare Tunnel both need the domain's DNS on Cloudflare. HTTPS for the domain and every studio subdomain is then automatic. | Domain yearly; Cloudflare free |

Payments stay on Razorpay as before.

So: **Hostinger for the server only; Supabase, R2 and Cloudflare chosen separately.** All three have Indian payment options and no long contracts.

## Docker or Kubernetes

Both are ready in this repository. They run the same images and the same pieces.

- **Start with Docker Compose** on one VPS: `docker-compose.yml` plus `docker-compose.tunnel.yml`. It has the fewest moving parts and handles hundreds of studios.
- **Move to Kubernetes (k3s)** when you add a second server, or want the web app to scale itself under load. The manifests are in `deploy/k8s`: rolling updates with no downtime, automatic scaling of the web pods (2 to 6), daily jobs as CronJobs, and the tunnel inside the cluster.

Moving from one to the other later is just stopping the old stack and starting the new one. No data moves, because none is stored on the server.

## First setup

1. **Cloudflare:** add the domain, and change its nameservers at the registrar to the two Cloudflare gives you.
2. **R2:** create a bucket, connect a public custom domain to it (for example `media.yourdomain.in`), then run `npm run r2:setup`.
3. **Supabase:** create a Pro project. Copy the pooler connection (port 6543) into `DATABASE_URL`, and the direct connection (port 5432) into `MIGRATION_DATABASE_URL`.
4. **Tunnel:** Cloudflare dashboard → Zero Trust → Networks → Tunnels → create one. Copy its token into `TUNNEL_TOKEN`. Add two public hostnames, `yourdomain.in` and `*.yourdomain.in`:
   - Docker: both pointing at `http://caddy:80`.
   - Kubernetes: both pointing at `http://web.shothut.svc.cluster.local:3000`.
5. **Cameras (FTP):** add a DNS record `ftp.yourdomain.in` → the VPS IP address, with the Cloudflare proxy **off** (grey cloud). In the Hostinger firewall, open port 2121 and the passive ports:
   - Docker: 30000–30100.
   - Kubernetes: 40000–40100.

   These are the only ports open to the internet besides SSH.
6. Fill in `.env.production` from `.env.example`, with `NEXT_PUBLIC_APP_MODE=cloud`.
7. Create the database tables: `npm run db:migrate -- --apply`.
8. Start the app:
   - **Docker:** `docker compose -f docker-compose.yml -f docker-compose.tunnel.yml up -d --build`
   - **Kubernetes (k3s):**
     1. Install k3s with `--disable traefik`.
     2. `kubectl create namespace shothut`
     3. `kubectl -n shothut create secret generic shothut-env --from-env-file=.env.production`
     4. Set your image names in `deploy/k8s/kustomization.yaml`.
     5. `kubectl apply -k deploy/k8s`

## Updating without disturbing studios

Studios' accounts, galleries and photos live in Supabase and R2, never on the server. Replacing the app with a new version can't touch them. The few ways an update *could* affect them are blocked:

- **Database changes run once, in order, and all-or-nothing.** `npm run db:migrate` keeps a record of every migration it has run. Each one runs inside a transaction: if it fails halfway, nothing changes. Running it twice does nothing the second time.
- **Data-changing migrations need a written reason.** A new migration may add tables, columns and functions freely. Anything that deletes or rewrites existing rows, or drops a table or column, is refused by CI and by the migrator unless the file explains it on a `-- data-safety:` line.
- **Released migrations can't be edited.** The migrator compares each applied migration with what ran. Changes go in a new file.
- **A broken release never replaces a working one.** The deploy runs migrations first and stops if one fails, before anything restarts. On Kubernetes, a new pod takes traffic only once it can reach the database, and old pods stay until it does.
- **Going back is safe.** Migrations only add, so the previous version still works against the updated database. To roll back, redeploy the previous image tag.
- **Paid plans are frozen.** Editing or deleting a plan in the super admin never changes what a studio already paid for.

### Never change these after launch

They protect things already stored. Changing one breaks those things for every studio.

| Setting | What breaks if it changes |
| --- | --- |
| `SECRET_BOX_KEY` | Saved FTP passwords and WhatsApp tokens can no longer be read. |
| `GUEST_ACCESS_SECRET` | Guests' selfie-match access links stop working. |
| `R2_BUCKET`, `NEXT_PUBLIC_R2_PUBLIC_BASE` | Every photo and album link points to the wrong place. |
| The Supabase project | All accounts and records are in it. Upgrade it in place; never swap it for a new one. |

Keep a copy of `.env.production` somewhere safe, away from the server.

### Also

- Turn on Supabase daily backups (on by default on Pro). Point-in-time recovery is an add-on.
- Never run `docker compose down -v` or delete the `ftp-spool` volume while cameras are uploading. Photos waiting to reach the app sit there.
- The R2 lifecycle rule only moves files older than a year to cheaper storage. It never deletes anything.

### First migration on a database you set up by hand

If you already ran the SQL files yourself in the Supabase editor, tell the migrator which ones are done, once:

```bash
npm run db:migrate -- --baseline 20261216001000_ai_sort_choice.sql --apply
```

Give it the last file you ran. From then on, `npm run db:migrate -- --apply` runs only what is new.

## How it runs: pipelines, logs, monitoring, traffic

ShotHut is one app (a "modular monolith") plus two small helpers: the photo indexer and the camera FTP bridge. That is deliberate. One codebase deploys in one step, and each piece still scales on its own: more web copies for visitors, more indexers for photo volume. Splitting it into separate services would add cost and failure points without making it faster at this size.

| Concern | What is in place | Where |
| --- | --- | --- |
| CI | Every push: typecheck, lint, all logic tests, the migration safety check, migrations on a fresh database, validation of the Docker and Kubernetes files, and a production build. | `.github/workflows/ci.yml` |
| CD | Pushes to `main` build both images and publish them to GitHub's registry, tagged with the commit. With `DEPLOY_HOST` set, CI then logs into the server, runs migrations from the new image, and only then restarts. A failure stops the deploy before anything restarts. | `.github/workflows/ci.yml` (deploy job) |
| Containers | One image for the web app and indexer, one for the FTP bridge. Secrets are never stored in an image. | `Dockerfile`, `docker-compose*.yml`, `deploy/k8s` |
| Scaling | More web copies: `--scale web=N` (Docker), or automatic from 2 to 6 on CPU (Kubernetes). More indexers drain the photo queue faster. No copy holds data, so any can be added or removed. | `docker-compose.yml`, `deploy/k8s/web.yaml` |
| Traffic control | Cloudflare in front blocks attacks and caches media worldwide. Caddy (Docker) or the Kubernetes Service spreads requests across web copies and skips unhealthy ones. Rolling updates keep at least one copy serving. | Cloudflare, `deploy/Caddyfile*`, `deploy/k8s/web.yaml` |
| Rate limiting | Per visitor, stored in the database so it holds across all copies: sign-in, password changes, device pairing, camera logins, selfie search, zip downloads, error reports and view counts. Guest galleries are deliberately not limited per address: a whole wedding venue often shares one internet address. | `backend/auth/rate-limit.ts` |
| Logging | App logs go to the container logs (`docker compose logs web` / `kubectl -n shothut logs deploy/web`), rotated automatically. Caddy writes one JSON line per request. Phone and browser errors are collected in the database and kept 90 days. | Docker/Kubernetes logs, `deploy/Caddyfile*`, `/api/telemetry` |
| Health | `/api/health?live=1` (process is up) and `/api/health` (database reachable, photo queue size). Docker restarts unhealthy containers; Kubernetes stops sending traffic to them. | `app/api/health` |
| Metrics | `/api/metrics`, for Grafana Cloud (free tier) or Prometheus. Set `METRICS_TOKEN` and scrape with `Authorization: Bearer <token>`. It reports uptime, memory, event-loop delay, database latency, studios by status, storage used, the indexing queue and failures, uploads in progress, and live events. | `app/api/metrics` |

### Alerts worth setting up (all free)

- **Uptime:** an external monitor (for example UptimeRobot or Better Stack) on `https://yourdomain.in/api/health` every minute, alerting you by WhatsApp, SMS or email.
- **Storage bill:** in Cloudflare, Billing → Notifications, alert when R2 usage passes an amount you choose. Your card is charged for whatever is stored. The super admin dashboard shows the same figure, and how much of it belongs to studios whose plan has ended.
- **Database:** Supabase sends usage emails. Watch database size and connections.
- **From `/api/metrics`:** alert when `shothut_db_up` is 0, when `shothut_event_loop_delay_seconds` stays above 0.2 (add web copies), or when `shothut_index_queue` stays above a few thousand for 30 minutes (add an indexer).
- **Sign-in protection at the edge (optional):** a Cloudflare rate-limiting rule on `/api/auth/login`, on top of the app's own limit.
