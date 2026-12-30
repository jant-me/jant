/**
 * What an uploaded file really is, judged by its bytes.
 *
 * An API client often labels a file `application/octet-stream`, or by an
 * extension that no longer fits. The label decides how the file is stored and
 * shown, so it is checked against the contents, which can also promote a file
 * that would be a download to a photo or video shown on the page.
 *
 * Promotion is a fixed list: JPEG, PNG, WebP, MP4, QuickTime, and HEIC, which
 * is converted or stays a download. Nothing here can answer HTML, SVG, or
 * another type a browser would run, whatever the bytes contain.
 */

import { ValidationError } from "./errors.js";
import {
  IMAGE_DIMENSION_PEEK_BYTES,
  parseImageDimensions,
} from "./image-dimensions.js";
import {
  readVideoMetadata,
  type ReadRange,
  type VideoMetadata,
} from "./mp4-metadata.js";
import {
  getStoredUploadPolicy,
  getStoredUploadSignaturePeekLength,
  sniffImageMimeType,
  validateStoredUploadSignature,
} from "./upload.js";

/** The label for a file whose type isn't known: served as a download. */
export const GENERIC_UPLOAD_TYPE = "application/octet-stream";

/** Extension a promoted file is stored under. */
const PROMOTED_TYPE_EXTENSIONS: Readonly<Record<string, string>> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

/**
 * Labels that are true but name a format Jant doesn't store as is. The file is
 * taken as unlabeled, so its contents decide what becomes of it.
 */
const CONTENT_DECIDED_TYPES = new Set([
  "image/heic",
  "image/heif",
  "video/quicktime",
]);

/**
 * `ftyp` major brands of files that hold video. The container also carries
 * audio (`M4A `), stills (`heic`, `avif`), and camera raw files (`crx `, whose
 * picture sits in a "video" track), so an unknown brand stays a download.
 */
const VIDEO_BRANDS: ReadonlyMap<string, string> = new Map([
  ["qt  ", "video/quicktime"],
  ...[
    "isom",
    "iso2",
    "iso3",
    "iso4",
    "iso5",
    "iso6",
    "mp41",
    "mp42",
    "avc1",
    "dash",
    "M4V ",
    "M4VH",
    "M4VP",
    "MSNV",
    "XAVC",
  ].map((brand) => [brand, "video/mp4"] as const),
]);

/** A file's bytes, wherever they are: in the request or already in storage. */
export interface UploadBytes {
  size: number;
  readRange: ReadRange;
}

export interface UploadContent extends VideoMetadata {
  /** The type to store the file as; `image/heic` still has to be converted. */
  mimeType: string;
  /** Extension to store it under, when the label didn't name this type. */
  extension?: string;
}

/**
 * The type an upload is accepted under.
 *
 * @param declaredType - The type the client sent
 * @returns The same type, or the generic one for formats whose contents decide
 * @example
 * ```ts
 * normalizeDeclaredUploadType("image/heic"); // "application/octet-stream"
 * normalizeDeclaredUploadType("image/png"); // "image/png"
 * ```
 */
export function normalizeDeclaredUploadType(declaredType: string): string {
  return CONTENT_DECIDED_TYPES.has(declaredType.toLowerCase())
    ? GENERIC_UPLOAD_TYPE
    : declaredType;
}

/** The video type a file's `ftyp` box names, or null for anything else. */
function videoTypeFromBrand(head: Uint8Array): string | null {
  if (head.length < 12) return null;
  const text = String.fromCharCode(...head.subarray(4, 12));
  if (!text.startsWith("ftyp")) return null;
  return VIDEO_BRANDS.get(text.slice(4)) ?? null;
}

async function probeVideo(file: UploadBytes): Promise<VideoMetadata | null> {
  try {
    return await readVideoMetadata(file.readRange, file.size);
  } catch {
    // Reading it is a courtesy. The file itself is stored either way.
    return null;
  }
}

/**
 * Decide what to store an uploaded file as, from its label and its contents.
 *
 * A photo is what its bytes say, whatever the label. A video is recognized
 * under a label that would make it a download, and only when it has a video
 * track. Any other label that promises a format Jant shows inline must match.
 *
 * @param declaredType - The type from {@link normalizeDeclaredUploadType}
 * @param file - The uploaded bytes
 * @returns The type to store, with the size and length the file states
 * @throws {ValidationError} When the file isn't the inline format it claims
 * @example
 * ```ts
 * await identifyUpload("application/octet-stream", clip);
 * // { mimeType: "video/mp4", extension: "mp4", width: 1080, height: 1920, durationSeconds: 8 }
 * ```
 */
export async function identifyUpload(
  declaredType: string,
  file: UploadBytes,
): Promise<UploadContent> {
  const head = await file.readRange(
    0,
    Math.min(IMAGE_DIMENSION_PEEK_BYTES, file.size),
  );
  const describe = (mimeType: string): UploadContent => ({
    mimeType,
    ...(mimeType === declaredType
      ? {}
      : { extension: PROMOTED_TYPE_EXTENSIONS[mimeType] }),
  });

  const imageType = sniffImageMimeType(head);
  if (imageType === "image/heic") return describe(imageType);
  if (imageType && imageType in PROMOTED_TYPE_EXTENSIONS) {
    return { ...describe(imageType), ...parseImageDimensions(imageType, head) };
  }

  if (getStoredUploadPolicy(declaredType)?.requiresSignatureCheck) {
    const error = validateStoredUploadSignature(
      declaredType,
      head.subarray(0, getStoredUploadSignaturePeekLength(declaredType)),
    );
    if (error) throw new ValidationError(error);
    return declaredType === "video/mp4"
      ? { ...describe(declaredType), ...(await probeVideo(file)) }
      : describe(declaredType);
  }

  const videoType = videoTypeFromBrand(head);
  const video = videoType && (await probeVideo(file));
  return videoType && video
    ? { ...describe(videoType), ...video }
    : describe(declaredType);
}
