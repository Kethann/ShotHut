import "server-only";
import {
  DeleteObjectCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { serverEnv } from "@/backend/env";
import { IMMUTABLE_CACHE, safeFilename, type StorageDriver } from "@/backend/storage/storage";

/** Cloudflare R2 (S3 API). Single master bucket, tenant isolation by key prefix. */
let client: S3Client | undefined;
function s3(): S3Client {
  if (!client) {
    client = new S3Client({
      region: "auto",
      endpoint: `https://${serverEnv.r2AccountId}.r2.cloudflarestorage.com`,
      credentials: { accessKeyId: serverEnv.r2AccessKeyId, secretAccessKey: serverEnv.r2SecretAccessKey },
    });
  }
  return client;
}

export const r2Driver: StorageDriver = {
  async presignPut(key, contentType, size) {
    const cmd = new PutObjectCommand({
      Bucket: serverEnv.r2Bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: size,
      CacheControl: IMMUTABLE_CACHE,
    });
    // Signing these headers makes R2 reject a body of a different size or type.
    return getSignedUrl(s3(), cmd, { expiresIn: 900, signableHeaders: new Set(["content-type", "content-length", "cache-control"]) });
  },
  async putObject(key, body, contentType) {
    await s3().send(
      new PutObjectCommand({ Bucket: serverEnv.r2Bucket, Key: key, Body: body, ContentType: contentType, CacheControl: IMMUTABLE_CACHE }),
    );
  },
  async downloadUrl(key, filename) {
    const cmd = new GetObjectCommand({
      Bucket: serverEnv.r2Bucket,
      Key: key,
      ResponseContentDisposition: `attachment; filename="${safeFilename(filename)}"`,
    });
    return getSignedUrl(s3(), cmd, { expiresIn: 600 });
  },
  async getObject(key) {
    try {
      const res = await s3().send(new GetObjectCommand({ Bucket: serverEnv.r2Bucket, Key: key }));
      return res.Body ? Buffer.from(await res.Body.transformToByteArray()) : null;
    } catch {
      return null;
    }
  },
  async getRange(key, start, end) {
    try {
      const res = await s3().send(new GetObjectCommand({ Bucket: serverEnv.r2Bucket, Key: key, Range: `bytes=${start}-${end}` }));
      return res.Body ? Buffer.from(await res.Body.transformToByteArray()) : null;
    } catch {
      return null;
    }
  },
  async headSize(key) {
    try {
      const res = await s3().send(new HeadObjectCommand({ Bucket: serverEnv.r2Bucket, Key: key }));
      return typeof res.ContentLength === "number" ? res.ContentLength : null;
    } catch {
      return null;
    }
  },
  async deleteObject(key) {
    await s3().send(new DeleteObjectCommand({ Bucket: serverEnv.r2Bucket, Key: key }));
  },
  async deletePrefix(prefix) {
    let token: string | undefined;
    let removed = 0;
    do {
      const page = await s3().send(new ListObjectsV2Command({ Bucket: serverEnv.r2Bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (page.Contents ?? []).flatMap((o) => (o.Key ? [{ Key: o.Key }] : []));
      if (keys.length) {
        await s3().send(new DeleteObjectsCommand({ Bucket: serverEnv.r2Bucket, Delete: { Objects: keys, Quiet: true } }));
        removed += keys.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return removed;
  },
  publicUrl(key) {
    if (/^tenants\/[^/]+\/events\//.test(key)) return `/api/event-media/${key}`;
    return `${serverEnv.r2PublicBase}/${key}`;
  },
};
