/**
 * Turning a HEIC photo into a JPEG with Cloudflare Image Transformations.
 *
 * Only Safari shows HEIC. The editor converts it in the browser; a photo sent
 * through the API arrives as it left the phone, and neither runtime can decode
 * it, so a site that has image transformations set up has Cloudflare do it.
 */

import type { AppConfig } from "../types.js";
import { getImageUrl, getMediaUrl, getPublicUrlForProvider } from "./image.js";
import { parseImageDimensions } from "./image-dimensions.js";
import { sniffImageMimeType } from "./upload.js";
import { isCloudflareWorker, readBounded } from "./url-fetch.js";

/**
 * The conversion itself takes under a second; the rest is a slow server
 * downloading several megabytes. A proxy in front of the site usually gives up
 * after 100 seconds, and storing the original instead has to fit before that.
 */
const CONVERSION_TIMEOUT_MS = 45_000;

/**
 * Largest JPEG taken. The body is held twice while it is read, in a Worker
 * whose memory is 128 MB; a 48 MP photo comes to about half of this.
 */
const MAX_JPEG_BYTES = 32 * 1024 * 1024;

/** The JPEG becomes the photo's only copy, so it is kept close to the original. */
const JPEG_OPTIONS = {
  format: "jpeg",
  quality: 90,
  metadata: "none",
} as const;

/** What it takes to have a stored file transformed. */
export interface ImageTransformTarget {
  /** `IMAGE_TRANSFORM_URL`; empty when the site has none. */
  transformUrl: string;
  /** Public address of the storage, when it has its own. */
  publicUrl?: string;
  sitePathPrefix: string;
  siteOrigin: string;
}

export interface ConvertedPhoto {
  bytes: Uint8Array;
  width: number;
  height: number;
}

/**
 * The image transformation settings of a site.
 *
 * @param config - The site's resolved configuration
 * @returns What {@link convertHeicToJpeg} needs
 * @example
 * ```ts
 * const target = getImageTransformTarget(c.var.appConfig);
 * ```
 */
export function getImageTransformTarget(
  config: Pick<
    AppConfig,
    | "imageTransformUrl"
    | "storageDriver"
    | "r2PublicUrl"
    | "s3PublicUrl"
    | "localPublicUrl"
    | "sitePathPrefix"
    | "siteOrigin"
  >,
): ImageTransformTarget {
  return {
    transformUrl: config.imageTransformUrl,
    publicUrl: getPublicUrlForProvider(
      config.storageDriver,
      config.r2PublicUrl,
      config.s3PublicUrl,
      config.localPublicUrl,
    ),
    sitePathPrefix: config.sitePathPrefix,
    siteOrigin: config.siteOrigin,
  };
}

/**
 * Ask for the JPEG. A Worker can't use the `/cdn-cgi/image/` address readers
 * use: from a Worker on the same zone, which is how a site and its media
 * domain are usually set up, it answers 404. `cf.image` is the same service.
 */
function requestJpeg(
  storageKey: string,
  target: ImageTransformTarget,
): Promise<Response> {
  const sourceUrl = getMediaUrl(
    storageKey,
    target.publicUrl,
    target.sitePathPrefix,
  );
  const signal = AbortSignal.timeout(CONVERSION_TIMEOUT_MS);
  if (isCloudflareWorker() && target.transformUrl.includes("/cdn-cgi/image")) {
    const init: RequestInit & { cf: { image: typeof JPEG_OPTIONS } } = {
      signal,
      cf: { image: JPEG_OPTIONS },
    };
    return fetch(new URL(sourceUrl, target.siteOrigin).toString(), init);
  }
  return fetch(getImageUrl(sourceUrl, target.transformUrl, JPEG_OPTIONS), {
    signal,
  });
}

/**
 * Convert a stored HEIC photo to a JPEG of the same size, upright and without
 * the camera's metadata.
 *
 * @param storageKey - Where the photo is stored, under a publicly served key
 * @param target - From {@link getImageTransformTarget}
 * @returns The JPEG
 * @throws When the service refuses it (an exhausted free quota answers
 *   `err=9422`), takes too long, or answers something that isn't a JPEG
 * @example
 * ```ts
 * const { bytes, width, height } = await convertHeicToJpeg(key, target);
 * ```
 */
export async function convertHeicToJpeg(
  storageKey: string,
  target: ImageTransformTarget,
): Promise<ConvertedPhoto> {
  const response = await requestJpeg(storageKey, target);
  if (!response.ok) {
    await response.body?.cancel().catch(() => {});
    const detail = response.headers.get("cf-resized");
    throw new Error(
      `the image service answered HTTP ${response.status}${detail ? ` (${detail})` : ""}`,
    );
  }

  const bytes = await readBounded(response, MAX_JPEG_BYTES);
  const size =
    sniffImageMimeType(bytes) === "image/jpeg"
      ? parseImageDimensions("image/jpeg", bytes)
      : null;
  if (!size) throw new Error("the image service didn't answer with a JPEG");
  return { bytes, ...size };
}
