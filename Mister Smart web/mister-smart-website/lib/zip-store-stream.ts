import fs from "fs";
import path from "path";
import zlib from "zlib";

export interface CachedFileCrcMeta {
  size: number;
  mtimeMs: number;
  crc32: number;
}

export interface ZipStoreLayout {
  localHeader: Buffer;
  centralDirAndEocd: Buffer;
  fileSize: number;
  totalSize: number;
  entryName: string;
}

// Fast fallback CRC-32 table in case zlib.crc32 is unavailable in an older runtime
let fallbackCrcTable: Uint32Array | null = null;
function getFallbackCrcTable(): Uint32Array {
  if (fallbackCrcTable) return fallbackCrcTable;
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  fallbackCrcTable = table;
  return table;
}

function updateCrc32(buf: Buffer, previous = 0): number {
  const nativeCrc = (zlib as unknown as { crc32?: (data: Buffer, value?: number) => number }).crc32;
  if (typeof nativeCrc === "function") {
    return nativeCrc(buf, previous) >>> 0;
  }
  const table = getFallbackCrcTable();
  let crc = (previous ^ 0xffffffff) >>> 0;
  for (let i = 0; i < buf.length; i++) {
    crc = table[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function computeFileCrc32(filePath: string): Promise<number> {
  return new Promise((resolve, reject) => {
    let crc = 0;
    const stream = fs.createReadStream(filePath, { highWaterMark: 256 * 1024 });
    stream.on("data", (chunk: string | Buffer) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      crc = updateCrc32(buf, crc);
    });
    stream.on("error", reject);
    stream.on("end", () => resolve(crc >>> 0));
  });
}

const memoryMetaCache = new Map<string, CachedFileCrcMeta>();

/**
 * Computes and caches CRC-32 of the installer binary so every download costs ~0% CPU.
 * Automatically invalidates whenever file size or mtimeMs changes.
 */
export async function getOrComputeFileCrcMeta(filePath: string): Promise<CachedFileCrcMeta> {
  const stat = await fs.promises.stat(filePath);
  const size = stat.size;
  const mtimeMs = Math.trunc(stat.mtimeMs);

  const mem = memoryMetaCache.get(filePath);
  if (mem && mem.size === size && mem.mtimeMs === mtimeMs) {
    return mem;
  }

  const metaPath = `${filePath}.crc.json`;
  try {
    const raw = await fs.promises.readFile(metaPath, "utf8");
    const parsed = JSON.parse(raw) as Partial<CachedFileCrcMeta>;
    if (
      parsed.size === size &&
      parsed.mtimeMs === mtimeMs &&
      typeof parsed.crc32 === "number" &&
      Number.isFinite(parsed.crc32)
    ) {
      const valid: CachedFileCrcMeta = { size, mtimeMs, crc32: parsed.crc32 >>> 0 };
      memoryMetaCache.set(filePath, valid);
      return valid;
    }
  } catch {
    // cache miss or corrupted meta file — recompute cleanly
  }

  const crc32 = await computeFileCrc32(filePath);
  const meta: CachedFileCrcMeta = { size, mtimeMs, crc32 };
  memoryMetaCache.set(filePath, meta);

  // Best-effort persist next to installer (ignore read-only FS errors)
  try {
    await fs.promises.writeFile(metaPath, JSON.stringify(meta), "utf8");
  } catch {
    // ignore if directory is not writable
  }

  return meta;
}

function toDosDateTime(ms: number): { dosTime: number; dosDate: number } {
  const d = new Date(ms || Date.now());
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const dosTime =
    ((d.getHours() & 0x1f) << 11) |
    ((d.getMinutes() & 0x3f) << 5) |
    ((Math.floor(d.getSeconds() / 2)) & 0x1f);
  const dosDate =
    (((year - 1980) & 0x7f) << 9) |
    (((d.getMonth() + 1) & 0x0f) << 5) |
    (d.getDate() & 0x1f);
  return { dosTime, dosDate };
}

/**
 * Builds a PKWARE-compliant single-entry ZIP (STORE / method 0) layout in memory.
 * Only ~150 bytes of headers are allocated; the actual installer bytes are streamed from disk.
 */
export function buildSingleFileZipStoreLayout(
  entryName: string,
  meta: CachedFileCrcMeta
): ZipStoreLayout {
  const cleanName = path.basename(entryName).replace(/[/\\:*?"<>|]/g, "_");
  const nameBuf = Buffer.from(cleanName, "utf8");
  const { dosTime, dosDate } = toDosDateTime(meta.mtimeMs);
  const fileSize = meta.size >>> 0;
  const crc32 = meta.crc32 >>> 0;

  // 1. Local File Header (30 + nameLen)
  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0); // signature
  localHeader.writeUInt16LE(20, 4);         // version needed (2.0)
  localHeader.writeUInt16LE(0x0800, 6);     // UTF-8 flag
  localHeader.writeUInt16LE(0, 8);          // method 0 = STORE
  localHeader.writeUInt16LE(dosTime, 10);
  localHeader.writeUInt16LE(dosDate, 12);
  localHeader.writeUInt32LE(crc32, 14);
  localHeader.writeUInt32LE(fileSize, 18);
  localHeader.writeUInt32LE(fileSize, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);         // extra len
  nameBuf.copy(localHeader, 30);

  // 2. Central Directory Header (46 + nameLen) + End of Central Directory (22)
  const cdLen = 46 + nameBuf.length;
  const cdOffset = localHeader.length + fileSize;
  const trailer = Buffer.alloc(cdLen + 22);

  // Central Directory Header
  trailer.writeUInt32LE(0x02014b50, 0);     // signature
  trailer.writeUInt16LE(20, 4);             // version made by
  trailer.writeUInt16LE(20, 6);             // version needed
  trailer.writeUInt16LE(0x0800, 8);         // UTF-8 flag
  trailer.writeUInt16LE(0, 10);             // method 0 = STORE
  trailer.writeUInt16LE(dosTime, 12);
  trailer.writeUInt16LE(dosDate, 14);
  trailer.writeUInt32LE(crc32, 16);
  trailer.writeUInt32LE(fileSize, 20);
  trailer.writeUInt32LE(fileSize, 24);
  trailer.writeUInt16LE(nameBuf.length, 28);
  trailer.writeUInt16LE(0, 30);             // extra len
  trailer.writeUInt16LE(0, 32);             // comment len
  trailer.writeUInt16LE(0, 34);             // disk start
  trailer.writeUInt16LE(0, 36);             // internal attrs
  trailer.writeUInt32LE(0, 38);             // external attrs
  trailer.writeUInt32LE(0, 42);             // relative offset of local header
  nameBuf.copy(trailer, 46);

  // End of Central Directory (22 bytes)
  const eocdOffset = cdLen;
  trailer.writeUInt32LE(0x06054b50, eocdOffset);      // signature
  trailer.writeUInt16LE(0, eocdOffset + 4);           // disk number
  trailer.writeUInt16LE(0, eocdOffset + 6);           // disk with CD
  trailer.writeUInt16LE(1, eocdOffset + 8);           // entries on disk
  trailer.writeUInt16LE(1, eocdOffset + 10);          // total entries
  trailer.writeUInt32LE(cdLen, eocdOffset + 12);      // size of CD
  trailer.writeUInt32LE(cdOffset, eocdOffset + 16);   // offset of CD
  trailer.writeUInt16LE(0, eocdOffset + 20);          // comment len

  return {
    localHeader,
    centralDirAndEocd: trailer,
    fileSize,
    totalSize: localHeader.length + fileSize + trailer.length,
    entryName: cleanName,
  };
}

/**
 * Creates a Web ReadableStream covering exact inclusive byte range [rangeStart, rangeEnd]
 * of the virtual ZIP file without buffering the installer in memory.
 */
export function createZipStoreRangeStream(
  filePath: string,
  layout: ZipStoreLayout,
  rangeStart: number,
  rangeEnd: number
): ReadableStream<Uint8Array> {
  const headerEnd = layout.localHeader.length;
  const dataEnd = headerEnd + layout.fileSize;

  let fileStream: fs.ReadStream | null = null;

  return new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        // Segment 1: Local File Header
        if (rangeStart < headerEnd) {
          const sliceStart = Math.max(0, rangeStart);
          const sliceEnd = Math.min(headerEnd, rangeEnd + 1);
          if (sliceEnd > sliceStart) {
            controller.enqueue(new Uint8Array(layout.localHeader.subarray(sliceStart, sliceEnd)));
          }
        }

        // Segment 2: Raw Installer Bytes from Disk
        const dataOverlapStart = Math.max(rangeStart, headerEnd);
        const dataOverlapEnd = Math.min(rangeEnd, dataEnd - 1);
        if (dataOverlapEnd >= dataOverlapStart) {
          const diskStart = dataOverlapStart - headerEnd;
          const diskEnd = dataOverlapEnd - headerEnd;
          await new Promise<void>((resolve, reject) => {
            fileStream = fs.createReadStream(filePath, {
              start: diskStart,
              end: diskEnd,
              highWaterMark: 128 * 1024,
            });
            fileStream.on("data", (chunk: string | Buffer) => {
              const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
              controller.enqueue(new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength));
            });
            fileStream.on("error", reject);
            fileStream.on("end", resolve);
          });
          fileStream = null;
        }

        // Segment 3: Central Directory + EOCD
        if (rangeEnd >= dataEnd) {
          const trailerStart = Math.max(0, rangeStart - dataEnd);
          const trailerEnd = Math.min(layout.centralDirAndEocd.length, rangeEnd - dataEnd + 1);
          if (trailerEnd > trailerStart) {
            controller.enqueue(
              new Uint8Array(layout.centralDirAndEocd.subarray(trailerStart, trailerEnd))
            );
          }
        }

        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
    cancel() {
      if (fileStream) {
        fileStream.destroy();
        fileStream = null;
      }
    },
  });
}

export function sanitizeReferralTag(raw: string | null | undefined): string {
  const clean = String(raw || "")
    .trim()
    .replace(/[^A-Za-z0-9_-]/g, "")
    .slice(0, 40);
  return clean.length >= 2 ? clean : "";
}
