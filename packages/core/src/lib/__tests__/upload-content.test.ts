import { describe, expect, it } from "vitest";
import {
  box,
  clipBytes,
  heicBytes,
  jpegBytes,
} from "../../__tests__/helpers/upload-files.js";
import {
  identifyUpload,
  normalizeDeclaredUploadType,
} from "../upload-content.js";

const GENERIC = "application/octet-stream";
const text = (value: string) => new TextEncoder().encode(value);

function identify(declaredType: string, bytes: Uint8Array) {
  return identifyUpload(normalizeDeclaredUploadType(declaredType), {
    size: bytes.length,
    readRange: async (offset, length) =>
      bytes.subarray(offset, offset + length),
  });
}

const HTML = "<!doctype html><script>alert(1)</script>";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>';

describe("identifyUpload", () => {
  it.each([
    ["an MP4", clipBytes(), "video/mp4", "mp4"],
    ["a MOV", clipBytes({ brand: "qt  " }), "video/quicktime", "mov"],
    ["a JPEG", jpegBytes(30, 20), "image/jpeg", "jpg"],
    ["a HEIC", heicBytes(), "image/heic", undefined],
  ])("recognizes %s sent without a type", async (_, bytes, type, extension) => {
    const content = await identify(GENERIC, bytes);
    expect(content.mimeType).toBe(type);
    expect(content.extension).toBe(extension);
  });

  it.each(["image/heic", "image/heif", "video/quicktime"])(
    "judges a file labeled %s by its contents",
    async (type) => {
      expect((await identify(type, heicBytes())).mimeType).toBe("image/heic");
      expect((await identify(type, text(HTML))).mimeType).toBe(GENERIC);
    },
  );

  it("recognizes a HEIC named and labeled as a JPEG", async () => {
    expect((await identify("image/jpeg", heicBytes())).mimeType).toBe(
      "image/heic",
    );
  });

  it("measures an MP4 sent as one", async () => {
    await expect(identify("video/mp4", clipBytes())).resolves.toEqual({
      mimeType: "video/mp4",
      width: 640,
      height: 360,
      durationSeconds: 4,
    });
  });

  it("keeps an MP4 sent as one when it can't be measured", async () => {
    await expect(
      identify("video/mp4", box("ftyp", text("isom"), new Uint8Array(4))),
    ).resolves.toEqual({ mimeType: "video/mp4" });
  });

  it.each([
    ["HTML", text(HTML)],
    ["SVG", text(SVG)],
    ["a script", text("GIF89a=1;alert(1)")],
    ["HTML behind an MP4 header", box("ftyp", text("isom"), text(HTML))],
    ["a QuickTime header alone", box("ftyp", text("qt  "), new Uint8Array(4))],
    ["an MP4 with sound only", clipBytes({ handler: "soun" })],
    ["an M4A", clipBytes({ brand: "M4A " })],
    ["a camera raw file", clipBytes({ brand: "crx " })],
    ["an unknown brand", clipBytes({ brand: "zzzz" })],
  ])("leaves %s a download", async (_, bytes) => {
    await expect(identify(GENERIC, bytes)).resolves.toEqual({
      mimeType: GENERIC,
    });
  });

  it.each(["image/jpeg", "image/png", "video/mp4", "application/pdf"])(
    "refuses HTML labeled %s",
    async (type) => {
      await expect(identify(type, text(HTML))).rejects.toThrow();
    },
  );

  it("keeps the label of a file it doesn't recognize", async () => {
    await expect(identify("text/html", text(HTML))).resolves.toEqual({
      mimeType: "text/html",
    });
    await expect(identify("audio/mp4", clipBytes())).resolves.toEqual({
      mimeType: "audio/mp4",
    });
  });

  it("stores the file as labeled when reading further into it fails", async () => {
    const bytes = clipBytes({ dataBytes: 100_000 });
    let reads = 0;
    const content = await identifyUpload(GENERIC, {
      size: bytes.length,
      readRange: async (offset, length) => {
        reads += 1;
        if (reads > 1) throw new Error("storage is down");
        return bytes.subarray(offset, offset + length);
      },
    });
    expect(content).toEqual({ mimeType: GENERIC });
  });
});
