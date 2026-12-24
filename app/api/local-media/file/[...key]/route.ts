import { createReadStream, promises as fs } from "node:fs";
import { Readable } from "node:stream";
import { IS_LOCAL } from "@/shared/config";
import { isValidKey, keyToPath } from "@/backend/storage/local-storage";
import { CONTENT_TYPE_BY_EXT, IMMUTABLE_CACHE, safeFilename } from "@/backend/storage/storage";

export const runtime = "nodejs";

/** Local-mode media server with HTTP byte-range support (video seeking/streaming). */
export async function GET(req: Request, ctx: { params: Promise<{ key: string[] }> }) {
  if (!IS_LOCAL) return new Response("Not found", { status: 404 });
  const key = (await ctx.params).key.join("/");
  if (!isValidKey(key)) return new Response("Not found", { status: 404 });
  if (/^tenants\/[^/]+\/events\//.test(key)) {
    const { GET } = await import("@/app/api/event-media/[...key]/route");
    return GET(req, ctx);
  }
  const file = keyToPath(key);
  let size: number;
  try {
    size = (await fs.stat(file)).size;
  } catch {
    return new Response("Not found", { status: 404 });
  }
  const type = CONTENT_TYPE_BY_EXT[key.split(".").pop() ?? ""] ?? "application/octet-stream";
  const download = new URL(req.url).searchParams.get("download");
  const base: Record<string, string> = {
    "Content-Type": type,
    "Accept-Ranges": "bytes",
    "Cache-Control": IMMUTABLE_CACHE,
    "Access-Control-Allow-Origin": "*",
  };
  if (download) base["Content-Disposition"] = `attachment; filename="${safeFilename(download)}"`;

  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    let start = range[1] ? Number(range[1]) : size - Number(range[2]);
    let end = range[1] && range[2] ? Number(range[2]) : size - 1;
    start = Math.max(0, start);
    end = Math.min(size - 1, end);
    if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const stream = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(stream, {
      status: 206,
      headers: { ...base, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  const stream = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(stream, { headers: { ...base, "Content-Length": String(size) } });
}
