import { afterEach, describe, expect, it, vi } from "vitest";
import { heicBytes, jpegBytes } from "../../__tests__/helpers/upload-files.js";
import { convertHeicToJpeg } from "../heic-conversion.js";

const KEY = "media/sit_1/files/med_1.heic";
const TARGET = {
  transformUrl: "https://media.example.com/cdn-cgi/image",
  publicUrl: "https://media.example.com",
  sitePathPrefix: "",
  siteOrigin: "https://blog.example.com",
};

function stubFetch(answer: () => Response | Promise<Response>) {
  const fetchMock = vi.fn(
    async (_url: string, _init?: RequestInit & { cf?: unknown }) => answer(),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

afterEach(() => vi.unstubAllGlobals());

describe("convertHeicToJpeg", () => {
  it("asks for a full-size JPEG without metadata", async () => {
    const fetchMock = stubFetch(() => new Response(jpegBytes(3024, 4032)));
    await expect(convertHeicToJpeg(KEY, TARGET)).resolves.toEqual({
      bytes: jpegBytes(3024, 4032),
      width: 3024,
      height: 4032,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://media.example.com/cdn-cgi/image/quality=90,format=jpeg,metadata=none/https://media.example.com/${KEY}`,
    );
  });

  // From a Worker on the media domain's zone, that address answers 404.
  it("uses cf.image on Workers", async () => {
    vi.stubGlobal("navigator", { userAgent: "Cloudflare-Workers" });
    const fetchMock = stubFetch(() => new Response(jpegBytes(30, 20)));
    await convertHeicToJpeg(KEY, TARGET);
    await convertHeicToJpeg(KEY, { ...TARGET, publicUrl: undefined });
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      `https://media.example.com/${KEY}`,
      `https://blog.example.com/${KEY}`,
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.cf).toEqual({
      image: { format: "jpeg", quality: 90, metadata: "none" },
    });
  });

  it("names the service's error code", async () => {
    stubFetch(
      () =>
        new Response("limit reached", {
          status: 429,
          headers: { "cf-resized": "err=9422" },
        }),
    );
    await expect(convertHeicToJpeg(KEY, TARGET)).rejects.toThrow(
      "HTTP 429 (err=9422)",
    );
  });

  it.each([
    ["the photo unchanged", heicBytes()],
    ["a page", new TextEncoder().encode("<!doctype html>")],
    ["a JPEG cut off before its size", jpegBytes(30, 20).subarray(0, 6)],
  ])("refuses %s as the answer", async (_, bytes) => {
    stubFetch(() => new Response(bytes));
    await expect(convertHeicToJpeg(KEY, TARGET)).rejects.toThrow("JPEG");
  });
});
