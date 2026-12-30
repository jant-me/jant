/**
 * What an MP4 or QuickTime file says about its picture, read on the server.
 *
 * The editor measures a clip in the browser before uploading it. A file sent
 * through the API has had none of that, and without a duration a short clip
 * is not played inline, without a size its frame is guessed. All three numbers
 * sit in the `moov` box, which cameras write after the video data, so this
 * walks the box headers and reads small ranges instead of the file.
 */

import { normalizeDurationSeconds } from "./video-playback.js";

/** Read `length` bytes at `offset`; fewer when the file ends first. */
export type ReadRange = (offset: number, length: number) => Promise<Uint8Array>;

export interface VideoMetadata {
  /** Pixels as displayed, after the track's rotation. */
  width?: number;
  height?: number;
  /** Whole seconds, rounded up, as the editor stores it. */
  durationSeconds?: number;
}

/** Bytes fetched per read: covers a track's headers without its sample table. */
const WINDOW_BYTES = 64 * 1024;

/**
 * Reads allowed per file. A camera file takes two or three. Each one is a
 * storage request, so a file built to scatter its boxes must not buy more.
 */
const MAX_READS = 12;

/** Boxes looked at per file, for the same reason. */
const MAX_BOXES = 512;

interface Box {
  type: string;
  payload: number;
  end: number;
}

class BoxReader {
  #window: DataView = new DataView(new ArrayBuffer(0));
  #windowStart = 0;
  #reads = 0;
  #boxes = 0;

  constructor(
    private readonly readRange: ReadRange,
    private readonly fileSize: number,
  ) {}

  /** `length` bytes at `offset`, or null past the end or over the budget. */
  async view(offset: number, length: number): Promise<DataView | null> {
    if (offset < 0 || offset + length > this.fileSize) return null;
    const inWindow =
      offset >= this.#windowStart &&
      offset + length <= this.#windowStart + this.#window.byteLength;
    if (!inWindow) {
      if (this.#reads >= MAX_READS) return null;
      this.#reads += 1;
      const bytes = await this.readRange(
        offset,
        Math.min(WINDOW_BYTES, this.fileSize - offset),
      );
      if (bytes.byteLength < length) return null;
      this.#window = new DataView(
        bytes.buffer,
        bytes.byteOffset,
        bytes.byteLength,
      );
      this.#windowStart = offset;
    }
    return new DataView(
      this.#window.buffer,
      this.#window.byteOffset + offset - this.#windowStart,
      length,
    );
  }

  /** The boxes directly inside a range, in file order. */
  async *children(start: number, end: number): AsyncGenerator<Box> {
    let position = start;
    while (position + 8 <= end) {
      if (this.#boxes >= MAX_BOXES) return;
      this.#boxes += 1;

      const header = await this.view(position, 8);
      if (!header) return;
      let size = header.getUint32(0);
      let headerSize = 8;
      if (size === 1) {
        // The real size follows as 64 bits, as it does for video over 4 GB.
        const large = await this.view(position + 8, 8);
        if (!large) return;
        size = Number(large.getBigUint64(0));
        headerSize = 16;
      } else if (size === 0) {
        size = end - position;
      }
      if (size < headerSize || position + size > end) return;

      yield {
        type: fourCharacters(header, 4),
        payload: position + headerSize,
        end: position + size,
      };
      position += size;
    }
  }

  async child(parent: Box, type: string): Promise<Box | null> {
    for await (const box of this.children(parent.payload, parent.end)) {
      if (box.type === type) return box;
    }
    return null;
  }
}

function fourCharacters(view: DataView, offset: number): string {
  return String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3),
  );
}

async function readDuration(
  reader: BoxReader,
  mvhd: Box,
): Promise<number | undefined> {
  const version = (await reader.view(mvhd.payload, 1))?.getUint8(0);
  // Version 1 holds its times and the duration as 64-bit numbers.
  const wide = version === 1;
  const view = await reader.view(mvhd.payload, wide ? 32 : 20);
  if (!view) return undefined;
  const timescale = view.getUint32(wide ? 20 : 12);
  const duration = wide ? Number(view.getBigUint64(24)) : view.getUint32(16);
  // All ones means the writer didn't know.
  const unknown = wide
    ? duration >= Number.MAX_SAFE_INTEGER
    : duration === 0xffffffff;
  if (!timescale || unknown) return undefined;
  return normalizeDurationSeconds(duration / timescale);
}

async function readDisplaySize(
  reader: BoxReader,
  tkhd: Box,
): Promise<Pick<VideoMetadata, "width" | "height">> {
  const version = (await reader.view(tkhd.payload, 1))?.getUint8(0);
  const matrixOffset = version === 1 ? 52 : 40;
  const view = await reader.view(tkhd.payload, matrixOffset + 44);
  if (!view) return {};
  // Sizes are 16.16 fixed point.
  const width = Math.round(view.getUint32(matrixOffset + 36) / 65536);
  const height = Math.round(view.getUint32(matrixOffset + 40) / 65536);
  if (!width || !height) return {};
  // A phone held upright records sideways and turns the picture with the
  // matrix. A quarter turn leaves nothing on its diagonal.
  const quarterTurn =
    view.getInt32(matrixOffset) === 0 && view.getInt32(matrixOffset + 16) === 0;
  return quarterTurn ? { width: height, height: width } : { width, height };
}

/**
 * Read the size and length of the first video track in an MP4 or QuickTime
 * file.
 *
 * @param readRange - Reads part of the file
 * @param fileSize - The file's size in bytes
 * @returns What the file says about its picture, or `null` when it has no
 *   video track that can be found, so it isn't a video that would play
 * @example
 * ```ts
 * await readVideoMetadata(async (o, n) => bytes.subarray(o, o + n), bytes.length);
 * // { width: 1080, height: 1920, durationSeconds: 8 }
 * ```
 */
export async function readVideoMetadata(
  readRange: ReadRange,
  fileSize: number,
): Promise<VideoMetadata | null> {
  const reader = new BoxReader(readRange, fileSize);
  const file: Box = { type: "", payload: 0, end: fileSize };
  const moov = await reader.child(file, "moov");
  if (!moov) return null;

  let durationSeconds: number | undefined;
  for await (const box of reader.children(moov.payload, moov.end)) {
    if (box.type === "mvhd") {
      durationSeconds = await readDuration(reader, box);
      continue;
    }
    if (box.type !== "trak") continue;

    let tkhd: Box | null = null;
    let isVideo = false;
    for await (const part of reader.children(box.payload, box.end)) {
      if (part.type === "tkhd") tkhd = part;
      if (part.type !== "mdia") continue;
      const hdlr = await reader.child(part, "hdlr");
      const handler = hdlr && (await reader.view(hdlr.payload, 12));
      isVideo = !!handler && fourCharacters(handler, 8) === "vide";
    }
    if (isVideo && tkhd) {
      return { ...(await readDisplaySize(reader, tkhd)), durationSeconds };
    }
  }
  return null;
}
