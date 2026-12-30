/**
 * Writing an uploaded file to its final place in storage.
 *
 * Both upload paths end here, the session (`upload-session.ts`) with the file
 * in temporary storage and the one-shot upload with it in the request, so a
 * file is stored the same way whichever one it came through.
 */

import type { MediaKind } from "../types.js";
import {
  convertHeicToJpeg,
  type ConvertedPhoto,
  type ImageTransformTarget,
} from "../lib/heic-conversion.js";
import type { StorageDriver, StorageObjectOptions } from "../lib/storage.js";
import {
  GENERIC_UPLOAD_TYPE,
  type UploadBytes,
  type UploadContent,
} from "../lib/upload-content.js";
import {
  generateStorageKey,
  generateStorageKeyForId,
  getStoredUploadPolicy,
} from "../lib/upload.js";
import type { MediaService } from "./media.js";

/** A stored file never changes; a replacement gets a new key. */
export const IMMUTABLE_CACHE_CONTROL = "public, max-age=31536000, immutable";

/** A file that can be written to storage as well as read. */
export interface UploadSource extends UploadBytes {
  writeTo(storageKey: string, options: StorageObjectOptions): Promise<void>;
}

export interface StoreUploadInput {
  siteId: string;
  mediaId: string;
  originalName: string;
  /** What `identifyUpload` found. */
  content: UploadContent;
  source: UploadSource;
  /** Measurements the client sent. */
  width?: number;
  height?: number;
  durationSeconds?: number;
}

export interface StoreUploadDeps {
  storage: StorageDriver;
  storageDriver: string;
  media: Pick<MediaService, "assertCanWriteBytes" | "withTemporaryObject">;
  imageTransform: ImageTransformTarget;
}

/** The stored file, as its media row describes it. */
export interface StoredUpload {
  filename: string;
  storageKey: string;
  originalName: string;
  mimeType: string;
  mediaKind: MediaKind;
  size: number;
  width?: number;
  height?: number;
  durationSeconds?: number;
}

/**
 * How an object of a type is served: its type, its disposition, its caching.
 *
 * @param contentType - The type it is stored as
 * @returns Options for writing it
 * @example
 * ```ts
 * getUploadObjectOptions("text/html").contentDisposition; // "attachment"
 * ```
 */
export function getUploadObjectOptions(
  contentType: string,
): StorageObjectOptions {
  return {
    contentType,
    contentDisposition:
      getStoredUploadPolicy(contentType)?.contentDisposition ?? "attachment",
    cacheControl: IMMUTABLE_CACHE_CONTROL,
  };
}

function toJpegName(name: string): string {
  return `${name.replace(/\.[^./\\]+$/, "")}.jpg`;
}

/**
 * Have a HEIC photo converted, or return null when it can't be: no service
 * set up, its free quota used up, an outage. The upload goes on without it.
 *
 * The service fetches the photo by URL, so for those seconds the original,
 * with where it was taken, is publicly reachable. It gets a key of its own
 * that nothing ever links to, instead of one that could be derived from the
 * published JPEG's, and no cache may keep it.
 */
async function convertPhoto(
  input: StoreUploadInput,
  deps: StoreUploadDeps,
): Promise<ConvertedPhoto | null> {
  if (!deps.imageTransform.transformUrl) return null;

  const { storageKey } = generateStorageKey(input.siteId, "source.heic");
  try {
    const photo = await deps.media.withTemporaryObject(
      {
        storageKey,
        provider: deps.storageDriver,
        reason: "heic-conversion",
        write: () =>
          input.source.writeTo(storageKey, {
            ...getUploadObjectOptions(GENERIC_UPLOAD_TYPE),
            cacheControl: "private, no-store",
          }),
        use: () => convertHeicToJpeg(storageKey, deps.imageTransform),
      },
      deps.storage,
    );
    // The JPEG is usually larger than the HEIC the quota was checked for.
    await deps.media.assertCanWriteBytes(photo.bytes.byteLength);
    return photo;
  } catch (error) {
    // eslint-disable-next-line no-console -- The upload succeeds, so say why the photo is a file
    console.warn(
      `[Jant] HEIC photo stored as a file: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

/**
 * Write an uploaded file to its final storage key, converting a HEIC photo to
 * JPEG on the way when the site can.
 *
 * @param input - The file, what it is, and what the client said about it
 * @param deps - Storage, and the image transformation settings
 * @returns What was stored; every field describes the stored bytes
 * @example
 * ```ts
 * const content = await identifyUpload("application/octet-stream", source);
 * const stored = await storeUpload({ siteId, mediaId, originalName, content, source }, deps);
 * await media.create({ id: mediaId, provider, ...stored });
 * ```
 */
export async function storeUpload(
  input: StoreUploadInput,
  deps: StoreUploadDeps,
): Promise<StoredUpload> {
  const { siteId, mediaId, originalName, content, source } = input;

  const isHeic = content.mimeType === "image/heic";
  const photo = isHeic ? await convertPhoto(input, deps) : null;
  if (photo) {
    const { filename, storageKey } = generateStorageKeyForId(
      siteId,
      mediaId,
      "jpg",
    );
    const mimeType = "image/jpeg";
    await deps.storage.put(
      storageKey,
      photo.bytes,
      getUploadObjectOptions(mimeType),
    );
    return {
      filename,
      storageKey,
      originalName: toJpegName(originalName),
      mimeType,
      mediaKind: "image",
      size: photo.bytes.byteLength,
      width: photo.width,
      height: photo.height,
    };
  }

  // Most browsers show nothing for a HEIC, so it is a file to download.
  const mimeType = isHeic ? GENERIC_UPLOAD_TYPE : content.mimeType;
  const { filename, storageKey } = generateStorageKeyForId(
    siteId,
    mediaId,
    content.extension ?? originalName,
  );
  await source.writeTo(storageKey, getUploadObjectOptions(mimeType));

  // A client's width without its height, or the reverse, says nothing about
  // the frame, so the two are taken together.
  const { width, height } =
    input.width && input.height ? input : content.width ? content : input;
  return {
    filename,
    storageKey,
    originalName,
    mimeType,
    mediaKind: getStoredUploadPolicy(mimeType)?.mediaKind ?? "document",
    size: source.size,
    width,
    height,
    durationSeconds: input.durationSeconds ?? content.durationSeconds,
  };
}
