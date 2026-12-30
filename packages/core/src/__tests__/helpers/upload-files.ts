/**
 * Uploads for tests: files small enough to write out by hand, and a storage
 * driver that keeps what it is given in memory.
 */

import type {
  PresignedPutOptions,
  StorageDriver,
  StorageObjectOptions,
} from "../../lib/storage.js";

function ascii(text: string): Uint8Array {
  return new TextEncoder().encode(text);
}

function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** An ISO-BMFF box. */
export function box(type: string, ...payload: Uint8Array[]): Uint8Array {
  const body = concat(...payload);
  const header = new Uint8Array(8);
  new DataView(header.buffer).setUint32(0, body.length + 8);
  header.set(ascii(type), 4);
  return concat(header, body);
}

export interface ClipOptions {
  brand?: string;
  /** Stored size, before the rotation. */
  width?: number;
  height?: number;
  /** Turn the picture a quarter, as a phone held upright does. */
  quarterTurn?: boolean;
  seconds?: number;
  handler?: string;
  /** Bytes of picture data between the header and `moov`. */
  dataBytes?: number;
  /** Write the 64-bit forms of the time fields. */
  wide?: boolean;
}

/** The `moov` box alone, which a camera writes last. */
export function clipIndex(options: ClipOptions = {}): Uint8Array {
  const { width = 640, height = 360, seconds = 4, wide = false } = options;

  const mvhd = new Uint8Array(wide ? 112 : 100);
  const mvhdView = new DataView(mvhd.buffer);
  mvhd[0] = wide ? 1 : 0;
  mvhdView.setUint32(wide ? 20 : 12, 600);
  if (wide) mvhdView.setBigUint64(24, BigInt(Math.round(seconds * 600)));
  else mvhdView.setUint32(16, Math.round(seconds * 600));

  const matrix = wide ? 52 : 40;
  const tkhd = new Uint8Array(matrix + 44);
  const tkhdView = new DataView(tkhd.buffer);
  tkhd[0] = wide ? 1 : 0;
  if (options.quarterTurn) {
    tkhdView.setInt32(matrix + 4, 65536);
    tkhdView.setInt32(matrix + 12, -65536);
  } else {
    tkhdView.setInt32(matrix, 65536);
    tkhdView.setInt32(matrix + 16, 65536);
  }
  tkhdView.setUint32(matrix + 36, width * 65536);
  tkhdView.setUint32(matrix + 40, height * 65536);

  const hdlr = concat(
    new Uint8Array(8),
    ascii(options.handler ?? "vide"),
    new Uint8Array(13),
  );
  return box(
    "moov",
    box("mvhd", mvhd),
    box("trak", box("tkhd", tkhd), box("mdia", box("hdlr", hdlr))),
  );
}

/** An MP4 (or, with `brand: "qt  "`, a MOV) with its index at the end. */
export function clipBytes(options: ClipOptions = {}): Uint8Array {
  return concat(
    box("ftyp", ascii(options.brand ?? "isom"), new Uint8Array(4)),
    box("mdat", new Uint8Array(options.dataBytes ?? 64)),
    clipIndex(options),
  );
}

/** The start of an iPhone HEIC, which is all that is read of one here. */
export function heicBytes(): Uint8Array {
  return concat(
    box("ftyp", ascii("heic"), new Uint8Array(4), ascii("mif1heic")),
    box("meta", new Uint8Array(32)),
  );
}

/** A JPEG up to its frame header, which carries its size. */
export function jpegBytes(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(24);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08]);
  const view = new DataView(bytes.buffer);
  view.setUint16(7, height);
  view.setUint16(9, width);
  return bytes;
}

export interface MemoryFile extends StorageObjectOptions {
  body: Uint8Array;
}

export interface MemoryStorage extends StorageDriver {
  files: Map<string, MemoryFile>;
}

/**
 * A storage driver over a Map.
 *
 * @param options.presign - Offer direct uploads, as an S3 driver does. The
 *   URL's path is the storage key, so a test can write there itself.
 */
export function createMemoryStorage(options?: {
  presign?: boolean;
}): MemoryStorage {
  const files = new Map<string, MemoryFile>();
  const describe = ({ body, ...info }: MemoryFile) => ({
    ...info,
    size: body.byteLength,
  });
  return {
    files,
    async put(key, body, opts) {
      files.set(key, {
        ...opts,
        body: new Uint8Array(await new Response(body).arrayBuffer()),
      });
    },
    async get(key, opts) {
      const file = files.get(key);
      if (!file) return null;
      const { offset, length } = opts?.range ?? {
        offset: 0,
        length: file.body.byteLength,
      };
      return {
        ...describe(file),
        body: new Response(file.body.slice(offset, offset + length))
          .body as ReadableStream,
      };
    },
    async head(key) {
      const file = files.get(key);
      return file ? describe(file) : null;
    },
    async delete(key) {
      files.delete(key);
    },
    async copy(source, dest, opts) {
      const file = files.get(source);
      if (!file) throw new Error(`Missing ${source}`);
      files.set(dest, { ...file, ...opts });
    },
    ...(options?.presign
      ? {
          async presignPut(key: string, opts: PresignedPutOptions) {
            return {
              url: `https://uploads.example.test/${key}`,
              method: "PUT" as const,
              headers: {
                "Content-Type": opts.contentType ?? "",
                "Content-Disposition": opts.contentDisposition ?? "",
              },
              expiresAt: Math.floor(Date.now() / 1000) + opts.expiresInSeconds,
            };
          },
        }
      : {}),
  };
}
