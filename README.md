# ShotHut

A white-label platform for photo studios, album labs and printers:

- **AR albums.** Guests scan a printed photo with their phone and the photo's video plays on top of it. No app or login is needed.
- **Live events.** Photos go from the camera to every guest's phone in seconds, through a 6-digit camera pairing code or camera FTP.
- **Storage wallet.** Studios prepay for storage (1 credit = 10 GB). There are no per-album fees.

## Where things are

| Folder | What's in it |
|---|---|
| `app/` | **Routes.** Every page and API route; the folder path is the URL (Next.js requires this folder at the top). `app/api/` holds the backend's HTTP endpoints. |
| `frontend/` | **What users see.** `components/` (screens by area: `layout`, `auth`, `home`, `gallery`, `events`, `studio`, `admin`, `billing`, `photos`, `viewer`, `qr`, `legal`, `platform`, and `ui` for small building blocks), `browser/` (code that runs only in the browser or phone app: AR photo recognition in `vision/`, `native/`, uploads, QR codes, telemetry), `fonts/` and `assets/fonts/`. |
| `backend/` | **Server only.** `auth/` (sessions, passwords, guest access), `billing/` (plans, payments, Razorpay), `database/` (`query.ts`), `storage/` (R2, downloads, zips), `events/` (live feed, people), `camera/` (pairing, sync), `photo-ai/` (faces, sharpness, AI Sort), `watermark/`, and `ftp-bridge/` (the camera FTP server). |
| `shared/` | **Used by both.** Types, prices and plans (`billing.ts`), config, branding, utilities. |
| `data/` | **Data.** `database/migrations/` (never edit one that has already run), `database/local/` (local-mode setup), `generated/` (made by scripts), sample photo credits. |
| `public/` | Static files served as-is (images, icons, AR assets). |
| `scripts/` | **Tooling.** Top level: what the server runs (`migrate`, `migration-safety`, `check-migrations`, `fetch-models`, `licenses`). `tests/`: automated checks. `tools/`: local helpers (seeding, smoke test, face accuracy). `generators/`: makers of site images and the watermark font. |
| `deploy/` | **Infrastructure.** Cloudflare, VPS and Kubernetes setup. Stays at this path: the VPS updater runs `deploy/vps/update.sh`. |
| `platforms/` | **Apps.** Android, iOS and desktop shells. |
| `docs/` | Guides and review notes. |

## Run it locally (no cloud accounts needed)

```bash
npm install
npm run dev          # http://localhost:3000
```

The first start creates a built-in Postgres database in `.local-data/`, applies every migration and adds the test accounts below.

- Storage is on disk.
- Payments are simulated.
- `.env.local` already holds random local secrets.

| Role | Email | Password |
|---|---|---|
| Super admin | superadmin@local.test | Admin@123 |
| Studio owner (Royal Frames) | studio@local.test | Studio@123 |
| Studio editor (Royal Frames) | editor@local.test | Editor@123 |
| Album lab | lab@local.test | Lab@123 |
| Printer | print@local.test | Print@123 |

Sign in at `/login`. Add `?studio=royal-frames` to see a studio's own branded login page.

`npm run db:reset` deletes all local data. The test accounts are created again on the next start.

### Try a live event

1. Sign in as the studio owner, go to **Live → New live event**, then tap **Guest QR**.
2. On a phone on the same Wi-Fi, open `http://<your-PC-IP>:3000/camera` and tap **Get pairing code**.
3. Type that code into **Pair a camera** on the event page. Photos taken on the phone appear in the guest gallery within about 3 seconds.
4. To send photos from a real camera over FTP:
   1. Run `npm run ftp` (port 2121).
   2. Set `FTP_PASV_URL` to your PC's LAN IP.
   3. On the camera, enter the server, port, username and password from the event page's **Camera FTP** card.

### People, timeline and highlights

1. Run `npm run models:fetch` once. It downloads about 260 MB of open-licence face models into `.models/`:
   - YuNet (MIT)
   - AuraFace (Apache-2.0, commercial use allowed)
2. Every new event photo is then indexed in the background:
   - capture time and camera (EXIF, or the time in the file name)
   - sharpness and burst stacks
   - faces, grouped into People
3. Guests get **Live · Highlights · People · Chapters** and **Find me** (selfie search; the selfie is never stored).
4. Studios can name people, hide them or merge them, and rename chapters.

Without the models, everything else still works; only People and Find me stay empty.

### Policy pages and licences

- `/pricing`, `/contact`, `/privacy`, `/terms`, `/refunds` and `/licenses` are public; the home page and galleries link to them. Razorpay checks these before approving live payments.
- Your business details come from the `NEXT_PUBLIC_COMPANY_*` values in `.env.example`. Until they're set, the pages show placeholders and, in development, a warning.
- `npm run licenses` rebuilds `THIRD_PARTY_LICENSES.txt`, `public/third-party-licenses.txt` and the `/licenses` page from the shipped npm packages plus the AI models, CDN libraries and fonts listed in `scripts/licenses.mjs`. It runs automatically before every build. If you add a model or a CDN library, add it to that list.
- Only use face models whose licence allows commercial use. The popular InsightFace `buffalo_l` and `antelopev2` packs do not.

## Checks

```bash
npm run typecheck    # TypeScript
npm run lint         # ESLint (0 warnings allowed)
npm run db:check     # applies every migration to a fresh Postgres + billing checks
npm run build
```

CI (`.github/workflows/ci.yml`) runs all four on every push.

## Go live (cloud mode)

What to buy (server, database, storage, domain), Docker vs Kubernetes, and how updates stay safe for studios: [docs/deploy.md](docs/deploy.md).

1. Copy `.env.example` into your hosting settings and set `NEXT_PUBLIC_APP_MODE=cloud`.
2. **Supabase:** run `npm run db:migrate -- --apply` (each migration runs once, in a transaction; see docs/deploy.md).
3. **Cloudflare R2:** create the bucket, then run `npm run r2:setup`. This sets up CORS and moves files older than a year to cheaper storage.
4. **Razorpay:** set the keys, and point the webhook at `/api/payments/razorpay/webhook`.
5. **Daily jobs.** On Vercel they're already listed in `vercel.json`. On your own server, call them once a day with `curl -H "Authorization: Bearer $CRON_SECRET" https://your-domain/api/cron/...` from crontab:
   - `/api/cron/expire` marks plans that have run out and deletes error reports older than 90 days (the privacy policy promises this).
   - `/api/cron/check-expirations` sends 15-day, 3-day and expiry-day album alerts, plus WhatsApp reminders.
6. **FTP bridge:** run `backend/ftp-bridge/ftp-bridge.ts` on a small always-on server with a public IP. Give it the same `BRIDGE_SECRET` as the app, and set `FTP_PUBLIC_HOST` in the app.
7. **Photo indexer:** run one or more copies of the app on Node.js servers (a VM or Docker, not Vercel serverless) with `PHOTO_INDEXER=on`, after running `npm run models:fetch`.
   - The copies share the queue in Postgres (`FOR UPDATE SKIP LOCKED`), so you can add machines as photo volume grows.
   - Supabase needs the `vector` extension; the migration enables it.
8. **Phone apps:**
   1. Set `CAP_SERVER_URL`.
   2. Run `npx cap add android` and `npx cap add ios` once, then `npm run cap:sync`.
   3. Set `APPLE_TEAM_ID`, `ANDROID_SHA256_CERT`, `ANDROID_PACKAGE` and `IOS_BUNDLE_ID`, so album and gallery links open inside the app.

   The apps load the live website, so a web deploy updates the apps too.

## Self-host and scale (Docker)

`docker-compose.yml` runs the whole platform on your own server. Supabase (database and logins) and Cloudflare R2 (files) stay managed, so every container is stateless: you can restart, replace or scale any of them without losing data.

```bash
cp .env.example .env.production      # cloud values, NEXT_PUBLIC_APP_MODE=cloud, ACME_EMAIL, CRON_SECRET
docker compose up -d --build         # web ×2, indexer ×1, ftp, caddy (HTTPS), cron, one-off model download
docker compose ps                    # every service should be "healthy"
```

| Service | What it does | How it scales |
|---|---|---|
| `web` | The app. Stateless. | `--scale web=N`; Caddy load-balances the replicas (least connections) and skips failing ones. |
| `indexer` | Faces, capture time, bursts. Same image with `PHOTO_INDEXER=on`. | `--scale indexer=N`, or run it on more machines. Workers share the Postgres queue (`FOR UPDATE SKIP LOCKED`), and a crashed worker's photos are picked up again after 3 minutes. |
| `caddy` | HTTPS and load balancing. Studio subdomains and custom domains get certificates automatically, only after `/api/tls-check` confirms the domain belongs to a studio. | One is enough. |
| `ftp` | Camera FTP bridge. It forwards photos to `web` over the internal network. | One per region; it holds no state. |
| `cron` | Daily jobs: plan expiry, reminders, privacy clean-up. | One. |

**Without Docker (a plain VM):** `NEXT_OUTPUT=standalone npm run build`, then copy `.next/static` to `.next/standalone/.next/static` and `public` to `.next/standalone/public`, and run `node server.js` from `.next/standalone` (with `FACE_MODELS_DIR` pointing at the models). The build never includes the local test database (`.local-data`) or the face models (`.models`).

**Built-in operations features**
- **Health:** `GET /api/health` returns database latency and the indexer queue length, or 503 if the database is down. `?live=1` is a dependency-free liveness check. Docker uses it, and you can point an uptime monitor such as UptimeRobot or Better Stack at it.
- **Shared rate limits:** these are stored in Postgres (`hit_rate_limit`), so they hold across every replica, with no Redis needed. They cover selfie search, login, camera pairing, FTP login and ZIP downloads.
- **Caching:** uploaded files are immutable, cached for a year, and served by Cloudflare's CDN straight from R2. App servers never stream media.
- **Database:** connect through the Supabase pooler (`DATABASE_URL` on port 6543, transaction mode). Each replica keeps at most 5 connections.
- **Logs:** Docker logs are rotated (5 × 20 MB per container). Read them with `docker compose logs -f web indexer`.
- **CI/CD:** every push runs typecheck, lint, the migration checks and a build, then builds both images. Pushes to `main` publish `ghcr.io/<repo>-app` and `-ftp`, tagged with the commit. To deploy, set `APP_IMAGE`/`FTP_IMAGE` to the new tag and run `docker compose up -d` (rolling replacement per service).
- **Backups:** turn on Supabase daily backups (point-in-time recovery on Pro) and R2 object versioning if you need undelete.

**When to scale what**
- The indexer queue keeps growing during events (`index_queue` in `/api/health`): add indexers. Throughput grows roughly in line with the number of workers.
- Web CPU stays above 70 %: add `web` replicas, or move to a second VM behind a cloud load balancer, pointed at the same Supabase and R2.
- The database is the limit: upgrade the Supabase compute size. Queries are indexed and tenant-scoped.
