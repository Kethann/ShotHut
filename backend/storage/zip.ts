import "server-only";

/**
 * Minimal streaming ZIP writer (STORE method: photos are already compressed).
 * - Folders: use "/" in entry names ("Moments/01 Morning/0001 DSC_1.jpg"); each part is cleaned separately.
 * - Each file keeps its own date (the photo's capture time), so file managers sort it correctly.
 * - ZIP64 when the archive passes 4 GB or 65,535 files, so big events never produce a broken file.
 * Memory stays at one file at a time.
 */
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(d: Date): { time: number; date: number } {
  const ok = !Number.isNaN(d.getTime()) && d.getFullYear() >= 1980 && d.getFullYear() <= 2107;
  const x = ok ? d : new Date(1980, 0, 1);
  return {
    time: (x.getHours() << 11) | (x.getMinutes() << 5) | Math.floor(x.getSeconds() / 2),
    date: ((x.getFullYear() - 1980) << 9) | ((x.getMonth() + 1) << 5) | x.getDate(),
  };
}

export interface ZipEntry {
  /** Path inside the ZIP; "/" makes folders. */
  name: string;
  /** Produces the file's bytes when it's this entry's turn (keeps memory to one file at a time). */
  load: () => Promise<Buffer | null>;
  /** File date shown by file managers; defaults to now. */
  date?: Date;
}

const MAX32 = 0xffffffff;
const MAX16 = 0xffff;

/** Safe ZIP path: each folder / file name cleaned for Windows, macOS and Android; no "..", no empty parts. */
export function zipPath(name: string, fallback: string): string {
  const parts = name
    .split("/")
    .map((s) => s.replace(/[\\:*?"<>|\u0000-\u001f]+/g, "_").replace(/[. ]+$/, "").trim())
    .filter((s) => s && s !== "." && s !== "..");
  return parts.length ? parts.join("/") : fallback;
}

export function zipStream(entries: ZipEntry[]): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let count = 0;
  let offset = 0;
  let i = 0;
  const used = new Set<string>();
  const fallbackDate = new Date();

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (i < entries.length) {
        const entry = entries[i++]!;
        const data = await entry.load().catch(() => null);
        if (!data) continue;
        let name = zipPath(entry.name, `photo-${i}.jpg`);
        for (let n = 2; used.has(name.toLowerCase()); n++) name = zipPath(entry.name, `photo-${i}.jpg`).replace(/(\.[^./]+)?$/, ` (${n})$1`);
        used.add(name.toLowerCase());
        const nameBuf = Buffer.from(name, "utf8");
        const crc = crc32(data);
        const when = dosTime(entry.date ?? fallbackDate);
        // A single photo is far below 4 GB, so only the offset can need ZIP64.
        const big = offset >= MAX32;

        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(big ? 45 : 20, 4);
        local.writeUInt16LE(0x0800, 6); // UTF-8 names
        local.writeUInt16LE(0, 8); // store
        local.writeUInt16LE(when.time, 10);
        local.writeUInt16LE(when.date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(nameBuf.length, 26);
        local.writeUInt16LE(0, 28);

        const extra = big ? Buffer.alloc(12) : Buffer.alloc(0);
        if (big) {
          extra.writeUInt16LE(0x0001, 0); // ZIP64 extended information
          extra.writeUInt16LE(8, 2);
          extra.writeBigUInt64LE(BigInt(offset), 4);
        }
        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(big ? 45 : 20, 4);
        cd.writeUInt16LE(big ? 45 : 20, 6);
        cd.writeUInt16LE(0x0800, 8);
        cd.writeUInt16LE(0, 10);
        cd.writeUInt16LE(when.time, 12);
        cd.writeUInt16LE(when.date, 14);
        cd.writeUInt32LE(crc, 16);
        cd.writeUInt32LE(data.length, 20);
        cd.writeUInt32LE(data.length, 24);
        cd.writeUInt16LE(nameBuf.length, 28);
        cd.writeUInt16LE(extra.length, 30);
        cd.writeUInt32LE(big ? MAX32 : offset, 42);
        central.push(cd, nameBuf, extra);
        count++;

        offset += local.length + nameBuf.length + data.length;
        controller.enqueue(Buffer.concat([local, nameBuf, data]));
        return; // one file per pull keeps memory flat
      }

      const cdBuf = Buffer.concat(central);
      const tail: Buffer[] = [cdBuf];
      const needs64 = offset >= MAX32 || cdBuf.length >= MAX32 || count >= MAX16;
      if (needs64) {
        const z64 = Buffer.alloc(56);
        z64.writeUInt32LE(0x06064b50, 0); // ZIP64 end of central directory
        z64.writeBigUInt64LE(44n, 4);
        z64.writeUInt16LE(45, 12);
        z64.writeUInt16LE(45, 14);
        z64.writeBigUInt64LE(BigInt(count), 24);
        z64.writeBigUInt64LE(BigInt(count), 32);
        z64.writeBigUInt64LE(BigInt(cdBuf.length), 40);
        z64.writeBigUInt64LE(BigInt(offset), 48);
        const loc = Buffer.alloc(20);
        loc.writeUInt32LE(0x07064b50, 0); // ZIP64 locator
        loc.writeBigUInt64LE(BigInt(offset + cdBuf.length), 8);
        loc.writeUInt32LE(1, 16);
        tail.push(z64, loc);
      }
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(Math.min(count, MAX16), 8);
      end.writeUInt16LE(Math.min(count, MAX16), 10);
      end.writeUInt32LE(Math.min(cdBuf.length, MAX32), 12);
      end.writeUInt32LE(Math.min(offset, MAX32), 16);
      tail.push(end);
      controller.enqueue(Buffer.concat(tail));
      controller.close();
    },
  });
}
