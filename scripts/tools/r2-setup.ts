/**
 * One-time Cloudflare R2 bucket setup:
 *   - CORS for direct browser uploads + byte-range video streaming
 *   - Lifecycle: objects older than 365 days → Infrequent Access (lower archive cost)
 *   - Abort incomplete multipart uploads after 2 days
 * Run: R2_ACCOUNT_ID=… R2_ACCESS_KEY_ID=… R2_SECRET_ACCESS_KEY=… R2_BUCKET=… ALLOWED_ORIGINS=https://arliving.app,https://*.arliving.app npm run r2:setup
 */
import {
  PutBucketCorsCommand,
  PutBucketLifecycleConfigurationCommand,
  S3Client,
} from "@aws-sdk/client-s3";

const need = (k: string): string => {
  const v = process.env[k];
  if (!v) throw new Error(`Missing ${k}`);
  return v;
};

const bucket = need("R2_BUCKET");
const s3 = new S3Client({
  region: "auto",
  endpoint: `https://${need("R2_ACCOUNT_ID")}.r2.cloudflarestorage.com`,
  credentials: { accessKeyId: need("R2_ACCESS_KEY_ID"), secretAccessKey: need("R2_SECRET_ACCESS_KEY") },
});
const origins = (process.env.ALLOWED_ORIGINS ?? "*").split(",").map((s) => s.trim()).filter(Boolean);

await s3.send(new PutBucketCorsCommand({
  Bucket: bucket,
  CORSConfiguration: {
    CORSRules: [
      // Uploads only from your own app origins
      { AllowedOrigins: origins, AllowedMethods: ["PUT"], AllowedHeaders: ["content-type", "cache-control"], MaxAgeSeconds: 86400 },
      // Reads (video textures, .mind, crops) from anywhere incl. Capacitor (capacitor://localhost)
      { AllowedOrigins: ["*"], AllowedMethods: ["GET", "HEAD"], AllowedHeaders: ["range"], ExposeHeaders: ["Accept-Ranges", "Content-Range", "Content-Length", "ETag"], MaxAgeSeconds: 86400 },
    ],
  },
}));
console.log("✓ CORS configured");

await s3.send(new PutBucketLifecycleConfigurationCommand({
  Bucket: bucket,
  LifecycleConfiguration: {
    Rules: [
      {
        ID: "archive-media-after-365-days",
        Status: "Enabled",
        Filter: { Prefix: "tenants/" },
        Transitions: [{ Days: 365, StorageClass: "STANDARD_IA" }],
      },
      {
        ID: "abort-stale-multipart",
        Status: "Enabled",
        Filter: { Prefix: "" },
        AbortIncompleteMultipartUpload: { DaysAfterInitiation: 2 },
      },
    ],
  },
}));
console.log("✓ Lifecycle configured (365d → Infrequent Access)");
