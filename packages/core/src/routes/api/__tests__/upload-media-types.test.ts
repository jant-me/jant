/**
 * A photo or video sent through the API without its type, as bulk imports
 * send them, is stored and shown as what it is.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import {
  clipBytes,
  createMemoryStorage,
  heicBytes,
  jpegBytes,
  type MemoryStorage,
} from "../../../__tests__/helpers/upload-files.js";
import { storagePurge } from "../../../db/schema.js";
import { uploadApiRoutes } from "../upload.js";
import { uploadsApiRoutes } from "../uploads.js";

const GENERIC = "application/octet-stream";
const TRANSFORM_ENV = {
  R2_PUBLIC_URL: "https://media.example.com",
  LOCAL_PUBLIC_URL: "https://media.example.com",
  S3_PUBLIC_URL: "https://media.example.com",
  IMAGE_TRANSFORM_URL: "https://media.example.com/cdn-cgi/image",
};

interface Uploaded {
  id: string;
  mediaKind: string;
  mimeType: string;
  originalName: string;
  size: number;
  width: number | null;
  height: number | null;
  durationSeconds: number | null;
}

interface Upload {
  name: string;
  bytes: Uint8Array;
  type?: string;
  meta?: Record<string, number>;
}

type Setup = ReturnType<typeof setUp>;

function setUp(
  options: {
    transform?: boolean;
    direct?: boolean;
    storage?: MemoryStorage;
  } = {},
) {
  const storage =
    options.storage ?? createMemoryStorage({ presign: options.direct });
  const { app, services, db } = createTestApp({
    authenticated: true,
    storage,
    env: {
      ...(options.transform ? TRANSFORM_ENV : {}),
      ...(options.direct ? { STORAGE_DRIVER: "s3" } : {}),
    },
  });
  app.route("/api/upload", uploadApiRoutes);
  app.route("/api/uploads", uploadsApiRoutes);
  return { app, services, db, storage };
}

async function sendWhole({ app }: Setup, upload: Upload): Promise<Response> {
  const form = new FormData();
  form.append(
    "file",
    new File([upload.bytes], upload.name, { type: upload.type ?? GENERIC }),
  );
  for (const [key, value] of Object.entries(upload.meta ?? {})) {
    form.append(key, String(value));
  }
  return app.request("/api/upload", { method: "POST", body: form });
}

async function sendInSession(
  { app, storage }: Setup,
  upload: Upload,
): Promise<Response> {
  const json = (body: unknown) => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const init = await app.request(
    "/api/uploads/init",
    json({
      filename: upload.name,
      contentType: upload.type ?? GENERIC,
      size: upload.bytes.length,
    }),
  );
  expect(init.status).toBe(200);
  const { id, transport } = (await init.json()) as {
    id: string;
    transport: { kind: string; url: string; headers: Record<string, string> };
  };
  if (transport.kind === "put") {
    await storage.put(new URL(transport.url).pathname.slice(1), upload.bytes, {
      contentType: transport.headers["Content-Type"],
    });
  } else {
    const sent = await app.request(transport.url, {
      method: "PUT",
      body: upload.bytes,
    });
    expect(sent.status).toBe(204);
  }
  return app.request(`/api/uploads/${id}/complete`, json(upload.meta ?? {}));
}

/** The one object left in storage, which the media row must describe. */
async function storedFile(setup: Setup, uploaded: Uploaded) {
  const row = await setup.services.media.getById(uploaded.id);
  const keys = [...setup.storage.files.keys()];
  expect(keys).toEqual([row?.storageKey]);
  const file = setup.storage.files.get(keys[0] ?? "");
  expect(file?.contentType).toBe(row?.mimeType);
  expect(file?.body.byteLength).toBe(row?.size);
  expect(row?.filename).toBe(keys[0]?.split("/").pop());
  await expect(setup.db.select().from(storagePurge)).resolves.toEqual([]);
  return { ...file, extension: keys[0]?.split(".").pop() };
}

const paths = [
  { path: "in one request", direct: false, send: sendWhole },
  { path: "in a session", direct: false, send: sendInSession },
  {
    path: "in a session, straight to storage",
    direct: true,
    send: sendInSession,
  },
];

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe.each(paths)("a file without a type, sent $path", (via) => {
  it.each([
    ["clip.MP4", "isom", "video/mp4", "mp4"],
    ["clip.mov", "qt  ", "video/quicktime", "mov"],
  ])("stores %s as a video", async (name, brand, mimeType, extension) => {
    const setup = setUp({ direct: via.direct });
    const res = await via.send(setup, {
      name,
      bytes: clipBytes({ brand, quarterTurn: true, seconds: 3.5 }),
    });
    expect(res.status).toBe(201);
    const uploaded = (await res.json()) as Uploaded;
    expect(uploaded).toMatchObject({
      mediaKind: "video",
      mimeType,
      originalName: name,
      width: 360,
      height: 640,
      durationSeconds: 4,
    });
    await expect(storedFile(setup, uploaded)).resolves.toMatchObject({
      contentDisposition: "inline",
      extension,
    });
  });

  it("stores a HEIC as the JPEG it was converted to", async () => {
    const setup = setUp({ direct: via.direct, transform: true });
    const jpeg = jpegBytes(3024, 4032);
    let source: { key: string; cacheControl?: string } | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const key = url.split("https://media.example.com/").pop() ?? "";
        const file = setup.storage.files.get(key);
        expect(file?.body).toEqual(heicBytes());
        source = { key, cacheControl: file?.cacheControl };
        return new Response(jpeg);
      }),
    );

    const res = await via.send(setup, {
      name: "IMG_1.HEIC",
      bytes: heicBytes(),
      // What the phone recorded, before it was turned upright.
      meta: { width: 4032, height: 3024 },
    });
    expect(res.status).toBe(201);
    const uploaded = (await res.json()) as Uploaded;
    expect(uploaded).toMatchObject({
      mediaKind: "image",
      mimeType: "image/jpeg",
      originalName: "IMG_1.jpg",
      size: jpeg.length,
      width: 3024,
      height: 4032,
    });
    await expect(storedFile(setup, uploaded)).resolves.toMatchObject({
      body: jpeg,
      contentDisposition: "inline",
      extension: "jpg",
    });

    // The original holds where it was taken. Its address must not be
    // derivable from the published one, nor kept by a cache.
    expect(source?.cacheControl).toBe("private, no-store");
    expect(source?.key).not.toContain(uploaded.id);
  });

  it.each([
    ["no service is set up", false, null],
    [
      "the free quota is used up",
      true,
      async () =>
        new Response("", {
          status: 429,
          headers: { "cf-resized": "err=9422" },
        }),
    ],
    [
      "the service can't be reached",
      true,
      async () => {
        throw new TypeError("fetch failed");
      },
    ],
    [
      "the service takes too long",
      true,
      (_url: string, init: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          );
        }),
    ],
    [
      "the service answers with the HEIC",
      true,
      async () => new Response(heicBytes()),
    ],
  ])("keeps a HEIC as a file when %s", async (_, transform, answer) => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(5));
    const fetchMock = vi.fn(answer ?? (async () => new Response("")));
    vi.stubGlobal("fetch", fetchMock);
    const setup = setUp({ direct: via.direct, transform });

    const res = await via.send(setup, {
      name: "IMG_1.HEIC",
      bytes: heicBytes(),
    });
    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(transform ? 1 : 0);
    const uploaded = (await res.json()) as Uploaded;
    expect(uploaded).toMatchObject({
      mediaKind: "document",
      mimeType: GENERIC,
      originalName: "IMG_1.HEIC",
    });
    await expect(storedFile(setup, uploaded)).resolves.toMatchObject({
      body: heicBytes(),
      contentDisposition: "attachment",
      extension: "HEIC",
    });
  });

  it.each([
    ["photo.jpg", "<!doctype html><script>alert(1)</script>"],
    ["photo.heic", '<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>'],
    ["clip.mp4", "\0\0\0\x20ftypisom<script>alert(1)</script>"],
  ])("leaves %s with a page inside a download", async (name, contents) => {
    const setup = setUp({ direct: via.direct, transform: true });
    const res = await via.send(setup, {
      name,
      bytes: new TextEncoder().encode(contents),
    });
    expect(res.status).toBe(201);
    const uploaded = (await res.json()) as Uploaded;
    expect(uploaded).toMatchObject({
      mediaKind: "document",
      mimeType: GENERIC,
    });
    await expect(storedFile(setup, uploaded)).resolves.toMatchObject({
      contentDisposition: "attachment",
    });
  });

  it("refuses a page labeled as a photo", async () => {
    const res = await via.send(setUp({ direct: via.direct }), {
      name: "photo.jpg",
      type: "image/jpeg",
      bytes: new TextEncoder().encode("<!doctype html>"),
    });
    expect(res.status).toBe(400);
  });
});

it("recognizes a long video sent in parts", async () => {
  // The picture data is zeros, so only what surrounds it is kept.
  const size = 96 * 1024 * 1024;
  const clip = clipBytes({ seconds: 90 });
  const storage = createMemoryStorage();
  const setup = setUp({
    storage: Object.assign(storage, {
      async createMultipartUpload(key: string, opts: { contentType: string }) {
        await storage.put(key, new Uint8Array(0), opts);
        return { uploadId: "upload", key };
      },
      async uploadPart(_key: string, _id: string, partNumber: number) {
        return { partNumber, etag: `etag-${partNumber}` };
      },
      async completeMultipartUpload(key: string) {
        const bytes = new Uint8Array(size);
        const head = clip.slice(0, 16 + 8);
        // The data box runs up to the index, which ends the file.
        const moov = clip.slice(16 + 72);
        new DataView(head.buffer).setUint32(16, size - 16 - moov.length);
        bytes.set(head);
        bytes.set(moov, size - moov.length);
        const file = storage.files.get(key);
        storage.files.set(key, { ...file, body: bytes });
      },
      async abortMultipartUpload() {},
    }),
  });
  const json = (body: unknown) => ({
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const init = await setup.app.request(
    "/api/uploads/init",
    json({ filename: "long.mp4", contentType: GENERIC, size }),
  );
  const { id, transport } = (await init.json()) as {
    id: string;
    transport: { kind: string; url: string };
  };
  expect(transport.kind).toBe("multipartRelay");
  const part = await setup.app.request(`${transport.url}?partNumber=1`, {
    method: "PUT",
    body: "part",
  });
  const res = await setup.app.request(
    `/api/uploads/${id}/complete`,
    json({ parts: [await part.json()] }),
  );
  expect(res.status).toBe(201);
  await expect(res.json()).resolves.toMatchObject({
    mediaKind: "video",
    mimeType: "video/mp4",
    size,
    width: 640,
    height: 360,
    durationSeconds: 90,
  });
});

it("keeps every file of a Live Photo pair", async () => {
  const setup = setUp({ transform: true });
  vi.stubGlobal("fetch", async () => new Response(jpegBytes(30, 20)));
  for (const upload of [
    { name: "IMG_1.HEIC", bytes: heicBytes() },
    { name: "IMG_1.MOV", bytes: clipBytes({ brand: "qt  " }) },
  ]) {
    expect((await sendWhole(setup, upload)).status).toBe(201);
  }
  const { media } = await setup.services.media.listPage({ limit: 10 });
  expect(media.map((item) => item.originalName).sort()).toEqual([
    "IMG_1.MOV",
    "IMG_1.jpg",
  ]);
});

it("deletes a HEIC left behind by a request that was cut off", async () => {
  const { services, storage, db } = setUp();
  const key = "media/sit_1/files/med_1.heic";
  void services.media.withTemporaryObject(
    {
      storageKey: key,
      provider: "local",
      reason: "test",
      write: () => storage.put(key, heicBytes()),
      use: () => new Promise(() => {}),
    },
    storage,
  );
  await vi.waitFor(() => expect(storage.files.has(key)).toBe(true));

  const later = Math.floor(Date.now() / 1000) + 3600;
  await services.media.purgeDueStorageObjects(
    { before: later, limit: 10, provider: "local" },
    storage,
  );
  expect(storage.files.has(key)).toBe(false);
  await expect(db.select().from(storagePurge)).resolves.toEqual([]);
});
