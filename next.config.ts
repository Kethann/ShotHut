import type { NextConfig } from "next";

const r2Host = process.env.NEXT_PUBLIC_R2_PUBLIC_BASE
  ? new URL(process.env.NEXT_PUBLIC_R2_PUBLIC_BASE).hostname
  : undefined;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // No floating "N" dev badge over the app.
  devIndicators: false,
  // Branding images (logo, login banner, studio banner) are sent through server actions; the default cap is 1 MB.
  experimental: { serverActions: { bodySizeLimit: "13mb" } },
  // Docker / VM builds set NEXT_OUTPUT=standalone: a self-contained server (node server.js) with only the files it needs.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  // Native binaries and runtime files loaded by path, which file tracing can't see on its own.
  outputFileTracingIncludes: {
    "/**": [
      "./node_modules/onnxruntime-node/bin/**/*",
      "./node_modules/@img/**/*",
      "./node_modules/@electric-sql/pglite/dist/**/*",
      "./node_modules/@electric-sql/pglite-pgvector/dist/**/*",
      "./data/database/migrations/*.sql",
      "./data/database/local/*.sql",
    ],
  },
  // Never ship the local test database or downloaded models inside a build: the code reads them by
  // path (process.cwd()), so tracing would otherwise copy a partial, unusable database and 100+ MB of models.
  outputFileTracingExcludes: {
    "/**": ["./.local-data/**/*", "./.models/**/*"],
  },
  // Loaded by Node at runtime (not bundled): PGlite reads its .wasm/.data files from node_modules.
  serverExternalPackages: ["@electric-sql/pglite", "@electric-sql/pglite-pgvector", "onnxruntime-node", "exifr", "postgres", "sharp"],
  images: r2Host ? { remotePatterns: [{ protocol: "https", hostname: r2Host }] } : undefined,
  // Dev only: the local database and photo store live in .local-data and change on every upload.
  // Without this the dev server rebuilds after each photo, slowing uploads and racing its own manifests.
  webpack(config, { dev }) {
    if (dev) {
      config.watchOptions = { ...config.watchOptions, ignored: ["**/node_modules/**", "**/.git/**", "**/.next/**", "**/.local-data/**", "**/.models/**"] };
    }
    return config;
  },
  async headers() {
    return [
      {
        source: "/.well-known/:file*",
        headers: [{ key: "Content-Type", value: "application/json" }],
      },
      {
        // Camera + motion sensors are needed by the public viewer and scanner.
        source: "/:path*",
        headers: [
          { key: "Permissions-Policy", value: "camera=(self), gyroscope=(self), accelerometer=(self), xr-spatial-tracking=(self)" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // No other site may show these pages inside a frame (stops click-jacking on sign-in, payments and admin).
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
          // HTTPS only, for the domain and every studio subdomain. Browsers ignore this on plain-HTTP local runs.
          { key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
