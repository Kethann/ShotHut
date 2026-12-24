# syntax=docker/dockerfile:1.7
# One image for the web app and the photo indexer (same code, PHOTO_INDEXER=on|off),
# plus a small separate image for the camera FTP bridge.
#
#   docker compose build            # uses .env.production as a build secret for NEXT_PUBLIC_* values
#   docker build --target app --secret id=buildenv,src=.env.production -t ar-living .
ARG NODE_VERSION=22

# ---------- dependencies (cached until package-lock.json changes) ----------
FROM node:${NODE_VERSION}-bookworm-slim AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

# ---------- build ----------
FROM deps AS build
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
# NEXT_PUBLIC_* values are compiled into the browser code, so the build needs them.
# They come in as a BuildKit secret: nothing from .env.production is stored in any image layer.
RUN --mount=type=secret,id=buildenv,target=/app/.env.production,required=false npm run build

# ---------- web app / indexer ----------
FROM node:${NODE_VERSION}-bookworm-slim AS app
WORKDIR /app
ARG APP_VERSION=dev
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    APP_VERSION=${APP_VERSION}
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
COPY --from=build --chown=node:node /app/scripts/fetch-models.mjs ./scripts/fetch-models.mjs
# Database migrations travel with the image, so a deploy runs exactly the migrations its code expects:
#   docker compose run --rm web node scripts/migrate.mjs --apply
COPY --from=build --chown=node:node /app/scripts/migrate.mjs /app/scripts/migration-safety.mjs ./scripts/
COPY --from=build --chown=node:node /app/data/database/migrations ./data/database/migrations
RUN mkdir -p .models .local-data && chown node:node .models .local-data
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health?live=1').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]

# ---------- camera FTP bridge ----------
FROM node:${NODE_VERSION}-bookworm-slim AS ftp
WORKDIR /app
ENV NODE_ENV=production
COPY package.json ./
RUN npm install --no-save --no-audit --no-fund "ftp-srv@$(node -p "require('./package.json').dependencies['ftp-srv']")" \
 && rm package.json
COPY backend/ftp-bridge/ftp-bridge.ts ./backend/ftp-bridge/ftp-bridge.ts
# Spool for photos waiting to reach the app; the compose volume mounted here inherits this owner.
RUN mkdir -p /spool && chown node:node /spool
ENV FTP_SPOOL_DIR=/spool
USER node
EXPOSE 2121
CMD ["node", "--experimental-strip-types", "backend/ftp-bridge/ftp-bridge.ts"]
