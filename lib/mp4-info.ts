/**
 * Reads the basics of an MP4 from its `moov` box: video size, duration and codec.
 * Works in the browser (album builder: decide whether to convert) and on the server (upload check).
 * Only the header is needed, so callers pass the first and last few MB of the file
 * (moov sits at the start of streaming-optimised files and at the end of others).
 */
export interface Mp4Info {
  width: number;
  height: number;
  durationSec: number;
  /** sample entry of the video track, e.g. "avc1" (H.264) or "hvc1" / "hev1" (HEVC) */
  codec: string | null;
}

interface Box {
  type: string;
  start: number; // payload start
  end: number;
}

/** How much of each end of a file to read for the header. */
export const MP4_HEADER_BYTES = 4 * 1024 * 1024;

const ascii = (b: Uint8Array, at: number) => String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

function* boxes(b: Uint8Array, v: DataView, start: number, end: number): Generator<Box> {
  let o = start;
  while (o + 8 <= end) {
    let size = v.getUint32(o);
    const type = ascii(b, o + 4);
    let header = 8;
    if (size === 1) {
      if (o + 16 > end) return;
      size = Number(v.getBigUint64(o + 8));
      header = 16;
    } else if (size === 0) {
      size = end - o;
    }
    if (size < header || o + size > end) return;
    yield { type, start: o + header, end: o + size };
    o += size;
  }
}

function parseMoov(b: Uint8Array, v: DataView, moov: Box): Mp4Info | null {
  const child = (box: Box, type: string) => {
    for (const c of boxes(b, v, box.start, box.end)) if (c.type === type) return c;
    return null;
  };
  let durationSec = 0;
  const mvhd = child(moov, "mvhd");
  if (mvhd) {
    const ver = b[mvhd.start]!;
    const timescale = ver === 1 ? v.getUint32(mvhd.start + 20) : v.getUint32(mvhd.start + 12);
    const duration = ver === 1 ? Number(v.getBigUint64(mvhd.start + 24)) : v.getUint32(mvhd.start + 16);
    if (timescale) durationSec = duration / timescale;
  }
  for (const trak of boxes(b, v, moov.start, moov.end)) {
    if (trak.type !== "trak") continue;
    const mdia = child(trak, "mdia");
    const hdlr = mdia && child(mdia, "hdlr");
    if (!mdia || !hdlr || ascii(b, hdlr.start + 8) !== "vide") continue;
    const tkhd = child(trak, "tkhd");
    if (!tkhd) continue;
    // width / height are the last 8 bytes of tkhd, 16.16 fixed point
    const width = Math.round(v.getUint32(tkhd.end - 8) / 65536);
    const height = Math.round(v.getUint32(tkhd.end - 4) / 65536);
    const minf = child(mdia, "minf");
    const stbl = minf && child(minf, "stbl");
    const stsd = stbl && child(stbl, "stsd");
    // stsd: version/flags (4) + entry count (4), then the first sample entry: size (4) + type (4)
    const codec = stsd && stsd.start + 16 <= stsd.end ? ascii(b, stsd.start + 12) : null;
    return { width, height, durationSec, codec };
  }
  return null;
}

/** Finds and parses `moov` in a chunk of the file. Null if it isn't fully inside the chunk. */
export function mp4InfoFromChunk(chunk: Uint8Array): Mp4Info | null {
  const v = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  // A chunk from the end starts mid-file: scan for the box type rather than walking from byte 0.
  for (let i = 4; i + 4 <= chunk.length; i++) {
    if (chunk[i] !== 0x6d || chunk[i + 1] !== 0x6f || chunk[i + 2] !== 0x6f || chunk[i + 3] !== 0x76) continue; // "moov"
    const size = v.getUint32(i - 4);
    if (size >= 8 && i - 4 + size <= chunk.length) {
      const info = parseMoov(chunk, v, { type: "moov", start: i + 4, end: i - 4 + size });
      if (info) return info;
    }
  }
  return null;
}

/** Reads a video file's header in the browser (first, then last, few MB). */
export async function mp4InfoFromFile(file: Blob): Promise<Mp4Info | null> {
  const head = new Uint8Array(await file.slice(0, MP4_HEADER_BYTES).arrayBuffer());
  const info = mp4InfoFromChunk(head);
  if (info || file.size <= MP4_HEADER_BYTES) return info;
  return mp4InfoFromChunk(new Uint8Array(await file.slice(file.size - MP4_HEADER_BYTES).arrayBuffer()));
}
