import { describe, expect, it } from "vitest";
import {
  box,
  clipBytes,
  clipIndex,
  type ClipOptions,
} from "../../__tests__/helpers/upload-files.js";
import { readVideoMetadata } from "../mp4-metadata.js";

function read(bytes: Uint8Array) {
  const ranges: number[] = [];
  const result = readVideoMetadata(async (offset, length) => {
    ranges.push(length);
    return bytes.subarray(offset, offset + length);
  }, bytes.length);
  return { result, ranges };
}

const measure = (options: ClipOptions) => read(clipBytes(options)).result;

describe("readVideoMetadata", () => {
  it("reads the size and rounds the length up", async () => {
    await expect(
      measure({ width: 1920, height: 1080, seconds: 7.2 }),
    ).resolves.toEqual({ width: 1920, height: 1080, durationSeconds: 8 });
  });

  it("gives a clip filmed upright its upright size", async () => {
    await expect(
      measure({ width: 1920, height: 1080, quarterTurn: true }),
    ).resolves.toMatchObject({ width: 1080, height: 1920 });
  });

  it("reads the 64-bit time fields", async () => {
    await expect(measure({ wide: true, seconds: 5 })).resolves.toEqual({
      width: 640,
      height: 360,
      durationSeconds: 5,
    });
  });

  it("finds an index behind the video data without reading the data", async () => {
    const { result, ranges } = read(clipBytes({ dataBytes: 5_000_000 }));
    await expect(result).resolves.toMatchObject({ width: 640 });
    expect(ranges.reduce((sum, length) => sum + length, 0)).toBeLessThan(
      200_000,
    );
  });

  it("skips video data whose size takes 64 bits", async () => {
    const mdat = box("mdat", new Uint8Array(32));
    const view = new DataView(mdat.buffer);
    view.setUint32(0, 1);
    view.setBigUint64(8, BigInt(mdat.length));
    const index = clipIndex();
    const file = new Uint8Array(mdat.length + index.length);
    file.set(mdat);
    file.set(index, mdat.length);
    await expect(read(file).result).resolves.toMatchObject({ width: 640 });
  });

  it("answers null for a file with no video track", async () => {
    await expect(measure({ handler: "soun" })).resolves.toBeNull();
    await expect(read(box("ftyp", new Uint8Array(8))).result).resolves.toBe(
      null,
    );
  });

  it("answers null for a file cut short", async () => {
    const bytes = clipBytes();
    await expect(
      read(bytes.subarray(0, bytes.length - 40)).result,
    ).resolves.toBeNull();
  });

  it("stops reading a file built to scatter its boxes", async () => {
    const spread = box("free", new Uint8Array(70_000));
    const file = new Uint8Array(spread.length * 40);
    for (let i = 0; i < 40; i += 1) file.set(spread, i * spread.length);
    const { result, ranges } = read(file);
    await expect(result).resolves.toBeNull();
    expect(ranges.length).toBeLessThanOrEqual(12);
  });
});
