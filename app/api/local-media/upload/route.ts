import { createWriteStream, promises as fs } from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { IS_LOCAL } from "@/shared/config";
import { keyToPath, verifyUploadSignature } from "@/backend/storage/local-storage";

export const runtime = "nodejs";

/** Local-mode stand-in for an R2 presigned PUT. Enforces the signed size and type. */
export async function PUT(req: Request) {
  if (!IS_LOCAL) return new Response("Not found", { status: 404 });
  const u = new URL(req.url);
  const key = u.searchParams.get("key") ?? "";
  const type = u.searchParams.get("type") ?? "";
  const size = u.searchParams.get("size") ?? "";
  const exp = u.searchParams.get("exp") ?? "";
  const sig = u.searchParams.get("sig") ?? "";
  if (!verifyUploadSignature(key, type, size, exp, sig)) return new Response("Signature invalid or expired", { status: 403 });
  if ((req.headers.get("content-type") ?? "") !== type) return new Response("Content-Type mismatch", { status: 400 });
  if (!req.body) return new Response("Empty body", { status: 400 });

  const expected = Number(size);
  const file = keyToPath(key);
  await fs.mkdir(path.dirname(file), { recursive: true });

  let received = 0;
  const counter = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, ctl) {
      received += chunk.byteLength;
      if (received > expected) ctl.error(new Error("Body larger than signed size"));
      else ctl.enqueue(chunk);
    },
  });
  try {
    await pipeline(Readable.fromWeb(req.body.pipeThrough(counter) as import("node:stream/web").ReadableStream), createWriteStream(file));
  } catch {
    await fs.rm(file, { force: true });
    return new Response("Upload failed", { status: 400 });
  }
  if (received !== expected) {
    await fs.rm(file, { force: true });
    return new Response("Size mismatch", { status: 400 });
  }
  return new Response(null, { status: 200 });
}
