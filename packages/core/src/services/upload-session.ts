/**
 * Upload Session Service
 *
 * Orchestrates temporary uploads, provider-specific transports, and final media
 * creation. Routes stay thin: validate request -> call this service -> format
 * response.
 */

import { and, asc, eq, inArray, lt } from "drizzle-orm";
import type { Database } from "../db/index.js";
import type { Media } from "../types.js";
import {
  sqliteSchemaBundle,
  type DatabaseSchema,
} from "../db/schema-bundle.js";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../lib/errors.js";
import { createEntityId } from "../lib/ids.js";
import type { ImageTransformTarget } from "../lib/heic-conversion.js";
import {
  identifyUpload,
  normalizeDeclaredUploadType,
} from "../lib/upload-content.js";
import {
  detectPosterMimeType,
  getPosterExtension,
  getPosterStorageKey,
  getStoredUploadPolicy,
  getTemporaryPosterStorageKey,
  getTemporaryUploadStorageKey,
  validateStoredUploadMetadata,
  validateStoredUploadSignature,
  generateStorageKeyForId,
} from "../lib/upload.js";
import {
  supportsCopy,
  supportsMultipart,
  supportsPresignedPut,
  type PresignedPutTarget,
  type StorageDriver,
  type StorageObjectOptions,
  type UploadedPart,
} from "../lib/storage.js";
import { now } from "../lib/time.js";
import type { MediaService } from "./media.js";
import {
  getUploadObjectOptions,
  IMMUTABLE_CACHE_CONTROL,
  storeUpload,
  type UploadSource,
} from "./stored-upload.js";

const DEFAULT_UPLOAD_TTL_SECONDS = 15 * 60;
const RELAY_MULTIPART_THRESHOLD = 95 * 1024 * 1024;
const RELAY_MULTIPART_PART_SIZE = 50 * 1024 * 1024;
const DEFAULT_EXPIRED_UPLOAD_CLEANUP_LIMIT = 20;
/** Text files whose opening is kept as the summary shown on their card. */
const SUMMARIZED_TEXT_TYPES = new Set([
  "text/plain",
  "text/markdown",
  "text/csv",
]);
type CleanupableUploadSessionState = "pending" | "uploaded" | "failed";
const CLEANUPABLE_UPLOAD_SESSION_STATES = [
  "pending",
  "uploaded",
  "failed",
] as const satisfies readonly CleanupableUploadSessionState[];

export interface InitiateUploadData {
  originalName: string;
  contentType: string;
  size: number;
  checksumSha256?: string;
}

export interface CompleteUploadData {
  width?: number;
  height?: number;
  durationSeconds?: number;
  blurhash?: string;
  waveform?: string;
  summary?: string;
  chars?: number;
  parts?: UploadedPart[];
}

/** One file in one request, with what the client said about it. */
export interface UploadFileData {
  file: File;
  width?: number;
  height?: number;
  durationSeconds?: number;
  alt?: string;
  blurhash?: string;
  waveform?: string;
  /** Text files only; taken from their first characters when left out. */
  summary?: string;
  /** Kept for a video; any other file is stored without it. */
  poster?: File;
}

/** What storing an uploaded file takes. */
export interface StoreFileDeps {
  storage: StorageDriver;
  storageDriver: string;
  /** Has HEIC photos converted, when the site is set up for it. */
  imageTransform: ImageTransformTarget;
}

export interface RelayTransport {
  kind: "relay";
}

export interface MultipartRelayTransport {
  kind: "multipartRelay";
  partSize: number;
}

export interface PutTransport extends PresignedPutTarget {
  kind: "put";
}

export type UploadTransport =
  RelayTransport | MultipartRelayTransport | PutTransport;

export interface InitiateUploadResult {
  id: string;
  transport: UploadTransport;
}

export interface UploadSessionService {
  initiate(
    data: InitiateUploadData,
    deps: {
      storage: StorageDriver;
      storageDriver: string;
      maxFileSizeMB: number;
    },
  ): Promise<InitiateUploadResult>;
  uploadRelayBody(
    id: string,
    bytes: Uint8Array,
    deps: { storage: StorageDriver },
  ): Promise<void>;
  uploadRelayPart(
    id: string,
    partNumber: number,
    bytes: ArrayBuffer,
    deps: { storage: StorageDriver },
  ): Promise<UploadedPart>;
  uploadPoster(
    id: string,
    bytes: Uint8Array,
    deps: { storage: StorageDriver },
  ): Promise<void>;
  complete(
    id: string,
    data: CompleteUploadData,
    deps: StoreFileDeps,
  ): Promise<Media>;
  /**
   * Store a file sent whole in one request, without a session.
   *
   * @param data - The file and its metadata
   * @param deps - Storage, size limit, and image transformation settings
   * @returns The created media row
   * @throws {ValidationError} When the file is too large, of a type Jant
   *   doesn't store, or not the format its type claims
   */
  uploadFile(
    data: UploadFileData,
    deps: StoreFileDeps & { maxFileSizeMB: number },
  ): Promise<Media>;
  /**
   * One batch of upload cleanup: expired sessions and their temporary files,
   * then deleted media past the recycle window.
   *
   * @returns What the batch removed, and `done` when neither list had a full
   *   batch left, so a caller walking to the end can stop
   */
  cleanupExpired(deps: {
    storage: StorageDriver;
    storageDriver: string;
    limit?: number;
  }): Promise<{
    abortedMultipartUploads: number;
    deletedSessions: number;
    deletedOrphanMedia: number;
    purgedStorageObjects: number;
    done: boolean;
  }>;
  abort(id: string, deps: { storage: StorageDriver }): Promise<void>;
}

export function createUploadSessionService(
  db: Database,
  siteId: string,
  media: MediaService,
  databaseSchema: DatabaseSchema = sqliteSchemaBundle,
): UploadSessionService {
  const { uploadSessions } = databaseSchema;

  type UploadSessionRow = typeof uploadSessions.$inferSelect;

  async function getSessionOrThrow(id: string): Promise<UploadSessionRow> {
    const row = await db
      .select()
      .from(uploadSessions)
      .where(and(eq(uploadSessions.siteId, siteId), eq(uploadSessions.id, id)))
      .limit(1);
    if (!row[0]) {
      throw new NotFoundError("Upload session");
    }
    return row[0];
  }

  function assertSessionActive(session: UploadSessionRow): void {
    if (session.state === "completed") {
      throw new ConflictError("This upload is already complete.");
    }

    if (session.state === "aborted") {
      throw new ConflictError("This upload has already been cancelled.");
    }

    if (session.expiresAt <= now()) {
      throw new ValidationError("This upload link expired. Start again.");
    }
  }

  async function updateSession(
    id: string,
    values: Partial<typeof uploadSessions.$inferInsert>,
  ): Promise<void> {
    await db
      .update(uploadSessions)
      .set({ ...values, updatedAt: now() })
      .where(and(eq(uploadSessions.siteId, siteId), eq(uploadSessions.id, id)));
  }

  async function readBytes(
    storage: StorageDriver,
    key: string,
    range: { offset: number; length: number },
  ): Promise<Uint8Array> {
    const object = await storage.get(key, { range });
    if (!object) {
      throw new ValidationError("The uploaded file could not be found.");
    }

    const buffer = await new Response(object.body).arrayBuffer();
    return new Uint8Array(buffer);
  }

  async function deleteIfPresent(
    storage: StorageDriver,
    key: string,
  ): Promise<void> {
    await storage.delete(key).catch(() => {});
  }

  async function tryDelete(
    storage: StorageDriver,
    key: string,
  ): Promise<boolean> {
    try {
      await storage.delete(key);
      return true;
    } catch {
      return false;
    }
  }

  async function copyObject(
    storage: StorageDriver,
    sourceKey: string,
    destKey: string,
    opts: StorageObjectOptions,
  ): Promise<void> {
    if (supportsCopy(storage)) {
      await storage.copy(sourceKey, destKey, opts);
      return;
    }

    const source = await storage.get(sourceKey);
    if (!source) {
      throw new ValidationError("The uploaded file could not be found.");
    }
    await storage.put(destKey, source.body, opts);
  }

  async function sha256Base64(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const raw = new Uint8Array(digest);
    let ascii = "";
    for (const byte of raw) {
      ascii += String.fromCharCode(byte);
    }
    return btoa(ascii);
  }

  async function validateStoredChecksum(
    storage: StorageDriver,
    session: UploadSessionRow,
  ): Promise<void> {
    if (!session.expectedChecksumSha256) {
      return;
    }

    const object = await storage.get(session.tempStorageKey);
    if (!object) {
      throw new ValidationError("The uploaded file could not be found.");
    }

    const bytes = new Uint8Array(await new Response(object.body).arrayBuffer());
    const actualChecksum = await sha256Base64(bytes);
    if (actualChecksum !== session.expectedChecksumSha256) {
      throw new ValidationError("The uploaded file checksum does not match.");
    }
  }

  /** The uploaded file in temporary storage, once it is what was announced. */
  async function openStoredObject(
    storage: StorageDriver,
    session: UploadSessionRow,
  ): Promise<UploadSource> {
    const head = await storage.head(session.tempStorageKey);
    if (!head) {
      throw new ValidationError("The uploaded file could not be found.");
    }

    if (head.size !== session.expectedSize) {
      throw new ValidationError("The uploaded file size does not match.");
    }

    if (head.contentType !== session.expectedContentType) {
      throw new ValidationError("The uploaded file type does not match.");
    }

    return {
      size: session.expectedSize,
      readRange: (offset, length) =>
        readBytes(storage, session.tempStorageKey, { offset, length }),
      writeTo: (storageKey, options) =>
        copyObject(storage, session.tempStorageKey, storageKey, options),
    };
  }

  async function validatePoster(
    storage: StorageDriver,
    uploadId: string,
  ): Promise<{ contentType: string; ext: string } | null> {
    // Try each supported poster format
    for (const ext of ["webp", "png"] as const) {
      const posterTempKey = getTemporaryPosterStorageKey(siteId, uploadId, ext);
      const posterHead = await storage.head(posterTempKey);
      if (!posterHead) continue;

      const contentType =
        ext === "webp" ? "image/webp" : ("image/png" as string);
      if (posterHead.contentType !== contentType) {
        throw new ValidationError(
          "Poster content type does not match file extension.",
        );
      }

      const posterBytes = await readBytes(storage, posterTempKey, {
        offset: 0,
        length: 32,
      });
      const posterError = validateStoredUploadSignature(
        contentType,
        posterBytes,
      );
      if (posterError) {
        throw new ValidationError(posterError);
      }

      return { contentType, ext };
    }

    return null;
  }

  async function cleanupExpiredSessionArtifacts(
    session: UploadSessionRow,
    storage: StorageDriver,
  ): Promise<{ abortedMultipartUpload: boolean; cleaned: boolean }> {
    let cleaned = true;
    let abortedMultipartUpload = false;

    if (session.multipartUploadId) {
      if (!supportsMultipart(storage)) {
        return { abortedMultipartUpload: false, cleaned: false };
      }

      try {
        await storage.abortMultipartUpload(
          session.tempStorageKey,
          session.multipartUploadId,
        );
        abortedMultipartUpload = true;
      } catch {
        cleaned = false;
      }
    }

    const deletedSource = await tryDelete(storage, session.tempStorageKey);
    const deletedPosterWebp = await tryDelete(
      storage,
      getTemporaryPosterStorageKey(siteId, session.id, "webp"),
    );
    const deletedPosterPng = await tryDelete(
      storage,
      getTemporaryPosterStorageKey(siteId, session.id, "png"),
    );

    return {
      abortedMultipartUpload,
      cleaned:
        cleaned && deletedSource && (deletedPosterWebp || deletedPosterPng),
    };
  }

  return {
    async initiate(data, deps) {
      const contentType = normalizeDeclaredUploadType(data.contentType);
      const validationError = validateStoredUploadMetadata(
        contentType,
        data.size,
        { maxFileSizeMB: deps.maxFileSizeMB },
      );
      if (validationError) {
        throw new ValidationError(validationError);
      }

      const policy = getStoredUploadPolicy(contentType);
      if (!policy) {
        throw new ValidationError(
          `File type "${contentType}" is not supported.`,
        );
      }

      await media.assertCanWriteBytes(data.size);

      const sessionId = createEntityId("uploadSession");
      const mediaId = createEntityId("media");
      const finalObject = generateStorageKeyForId(
        siteId,
        mediaId,
        data.originalName,
      );
      const tempStorageKey = getTemporaryUploadStorageKey(
        siteId,
        sessionId,
        data.originalName,
      );
      const startedAt = now();
      let transport: UploadTransport = { kind: "relay" };
      let multipartUploadId: string | null = null;

      if (deps.storageDriver === "s3" && supportsPresignedPut(deps.storage)) {
        const presigned = await deps.storage.presignPut(tempStorageKey, {
          ...getUploadObjectOptions(contentType),
          checksumSha256: data.checksumSha256,
          expiresInSeconds: DEFAULT_UPLOAD_TTL_SECONDS,
        });
        transport = { kind: "put", ...presigned };
      } else if (
        data.size >= RELAY_MULTIPART_THRESHOLD &&
        supportsMultipart(deps.storage)
      ) {
        const upload = await deps.storage.createMultipartUpload(
          tempStorageKey,
          getUploadObjectOptions(contentType),
        );
        multipartUploadId = upload.uploadId;
        transport = {
          kind: "multipartRelay",
          partSize: RELAY_MULTIPART_PART_SIZE,
        };
      }

      await db.insert(uploadSessions).values({
        id: sessionId,
        siteId,
        mediaId,
        originalName: data.originalName,
        filename: finalObject.filename,
        provider: deps.storageDriver,
        expectedContentType: contentType,
        expectedSize: data.size,
        expectedChecksumSha256: data.checksumSha256 ?? null,
        contentDisposition: policy.contentDisposition,
        tempStorageKey,
        finalStorageKey: finalObject.storageKey,
        multipartUploadId,
        state: "pending",
        expiresAt:
          transport.kind === "put"
            ? transport.expiresAt
            : startedAt + DEFAULT_UPLOAD_TTL_SECONDS,
        createdAt: startedAt,
        updatedAt: startedAt,
      });

      return {
        id: sessionId,
        transport,
      };
    },

    async uploadRelayBody(id, bytes, deps) {
      const session = await getSessionOrThrow(id);
      assertSessionActive(session);

      if (session.multipartUploadId) {
        throw new ConflictError("This upload expects multipart relay parts.");
      }

      if (bytes.byteLength !== session.expectedSize) {
        throw new ValidationError("The uploaded file size does not match.");
      }

      if (session.expectedChecksumSha256) {
        const actualChecksum = await sha256Base64(bytes);
        if (actualChecksum !== session.expectedChecksumSha256) {
          throw new ValidationError(
            "The uploaded file checksum does not match.",
          );
        }
      }

      await deps.storage.put(
        session.tempStorageKey,
        bytes,
        getUploadObjectOptions(session.expectedContentType),
      );
      await updateSession(id, { state: "uploaded" });
    },

    async uploadRelayPart(id, partNumber, bytes, deps) {
      const session = await getSessionOrThrow(id);
      assertSessionActive(session);

      if (!session.multipartUploadId || !supportsMultipart(deps.storage)) {
        throw new ConflictError(
          "This upload does not support multipart relay.",
        );
      }

      return deps.storage.uploadPart(
        session.tempStorageKey,
        session.multipartUploadId,
        partNumber,
        bytes,
      );
    },

    async uploadPoster(id, bytes, deps) {
      const session = await getSessionOrThrow(id);
      assertSessionActive(session);

      const detectedType = detectPosterMimeType(bytes);
      if (!detectedType) {
        throw new ValidationError(
          "Unsupported poster format. Only WebP and PNG are accepted.",
        );
      }

      const ext = getPosterExtension(detectedType);
      await deps.storage.put(
        getTemporaryPosterStorageKey(siteId, id, ext),
        bytes,
        {
          contentType: detectedType,
          cacheControl: IMMUTABLE_CACHE_CONTROL,
        },
      );
    },

    async complete(id, data, deps) {
      const session = await getSessionOrThrow(id);
      assertSessionActive(session);

      if (session.multipartUploadId) {
        if (!supportsMultipart(deps.storage)) {
          throw new ConflictError(
            "Storage no longer supports multipart uploads.",
          );
        }
        if (!data.parts || data.parts.length === 0) {
          throw new ValidationError(
            "Multipart uploads must include uploaded parts.",
          );
        }
        await deps.storage.completeMultipartUpload(
          session.tempStorageKey,
          session.multipartUploadId,
          data.parts,
        );
        await updateSession(id, { state: "uploaded" });
      } else if (session.state !== "uploaded" && deps.storageDriver !== "s3") {
        throw new ConflictError("Upload the file body before completing.");
      }

      try {
        if (session.multipartUploadId) {
          await validateStoredChecksum(deps.storage, session);
        }
        const source = await openStoredObject(deps.storage, session);
        const content = await identifyUpload(
          session.expectedContentType,
          source,
        );
        const posterInfo = await validatePoster(deps.storage, id);

        const stored = await storeUpload(
          {
            siteId,
            mediaId: session.mediaId,
            originalName: session.originalName,
            content,
            source,
            width: data.width,
            height: data.height,
            durationSeconds: data.durationSeconds,
          },
          { ...deps, media },
        );

        let posterKey: string | undefined;
        if (posterInfo) {
          posterKey = getPosterStorageKey(
            siteId,
            session.mediaId,
            posterInfo.ext,
          );
          await copyObject(
            deps.storage,
            getTemporaryPosterStorageKey(siteId, id, posterInfo.ext),
            posterKey,
            {
              contentType: posterInfo.contentType,
              cacheControl: IMMUTABLE_CACHE_CONTROL,
            },
          );
        }

        const created = await media.create({
          id: session.mediaId,
          ...stored,
          provider: deps.storageDriver,
          blurhash: data.blurhash,
          waveform: data.waveform,
          posterKey,
          summary: data.summary,
          chars: data.chars,
        });

        await deleteIfPresent(deps.storage, session.tempStorageKey);
        await deleteIfPresent(
          deps.storage,
          getTemporaryPosterStorageKey(siteId, id, "webp"),
        );
        await deleteIfPresent(
          deps.storage,
          getTemporaryPosterStorageKey(siteId, id, "png"),
        );
        await updateSession(id, { state: "completed" });

        return created;
      } catch (error) {
        await updateSession(id, { state: "failed" });
        throw error;
      }
    },

    async uploadFile(data, deps) {
      const { file } = data;
      const contentType = normalizeDeclaredUploadType(file.type);
      const validationError = validateStoredUploadMetadata(
        contentType,
        file.size,
        { maxFileSizeMB: deps.maxFileSizeMB },
      );
      if (validationError) {
        throw new ValidationError(validationError);
      }
      await media.assertCanWriteBytes(file.size);

      // The stream may not work once text() has read the file, so a text file
      // is written from the characters read for its summary.
      let textBytes: Uint8Array | undefined;
      const source: UploadSource = {
        size: file.size,
        readRange: async (offset, length) =>
          new Uint8Array(
            await file.slice(offset, offset + length).arrayBuffer(),
          ),
        writeTo: (storageKey, options) =>
          deps.storage.put(storageKey, textBytes ?? file.stream(), options),
      };
      const content = await identifyUpload(contentType, source);

      let summary = data.summary;
      let chars: number | undefined;
      if (SUMMARIZED_TEXT_TYPES.has(content.mimeType)) {
        try {
          const text = await file.text();
          textBytes = new TextEncoder().encode(text);
          chars = text.length;
          summary ||= text.slice(0, 100).trim() || undefined;
        } catch {
          // Ignore — summary and chars are optional
        }
      }

      const mediaId = createEntityId("media");
      const stored = await storeUpload(
        {
          siteId,
          mediaId,
          originalName: file.name,
          content,
          source,
          width: data.width,
          height: data.height,
          durationSeconds: data.durationSeconds,
        },
        { ...deps, media },
      );

      let posterKey: string | undefined;
      if (data.poster && stored.mediaKind === "video") {
        const posterBytes = new Uint8Array(await data.poster.arrayBuffer());
        const posterType = detectPosterMimeType(posterBytes);
        if (posterType) {
          posterKey = getPosterStorageKey(
            siteId,
            mediaId,
            getPosterExtension(posterType),
          );
          await deps.storage.put(posterKey, posterBytes, {
            contentType: posterType,
          });
        }
      }

      return media.create({
        id: mediaId,
        ...stored,
        provider: deps.storageDriver,
        alt: data.alt,
        blurhash: data.blurhash,
        waveform: data.waveform,
        posterKey,
        summary,
        chars,
      });
    },

    async abort(id, deps) {
      const session = await getSessionOrThrow(id);

      if (
        session.multipartUploadId &&
        session.state !== "completed" &&
        session.state !== "aborted" &&
        supportsMultipart(deps.storage)
      ) {
        await deps.storage
          .abortMultipartUpload(
            session.tempStorageKey,
            session.multipartUploadId,
          )
          .catch(() => {});
      }

      await deleteIfPresent(deps.storage, session.tempStorageKey);
      await deleteIfPresent(
        deps.storage,
        getTemporaryPosterStorageKey(siteId, id, "webp"),
      );
      await deleteIfPresent(
        deps.storage,
        getTemporaryPosterStorageKey(siteId, id, "png"),
      );
      await updateSession(id, { state: "aborted" });
    },

    async cleanupExpired(deps) {
      const limit = Math.max(
        1,
        Math.min(deps.limit ?? DEFAULT_EXPIRED_UPLOAD_CLEANUP_LIMIT, 200),
      );
      const expiredSessions = await db
        .select()
        .from(uploadSessions)
        .where(
          and(
            eq(uploadSessions.siteId, siteId),
            eq(uploadSessions.provider, deps.storageDriver),
            lt(uploadSessions.expiresAt, now()),
            inArray(uploadSessions.state, CLEANUPABLE_UPLOAD_SESSION_STATES),
          ),
        )
        .orderBy(asc(uploadSessions.expiresAt))
        .limit(limit);

      let deletedSessions = 0;
      let abortedMultipartUploads = 0;

      for (const session of expiredSessions) {
        const cleanup = await cleanupExpiredSessionArtifacts(
          session,
          deps.storage,
        );
        if (!cleanup.cleaned) {
          continue;
        }

        if (cleanup.abortedMultipartUpload) {
          abortedMultipartUploads += 1;
        }

        await db
          .delete(uploadSessions)
          .where(
            and(
              eq(uploadSessions.siteId, siteId),
              eq(uploadSessions.id, session.id),
            ),
          );
        deletedSessions += 1;
      }

      // Physically delete storage objects whose recycle window has elapsed.
      // Skips any object a live media row still references (re-uploads).
      const purgedStorageObjects = await media.purgeDueStorageObjects(
        { before: now(), limit, provider: deps.storageDriver },
        deps.storage,
      );

      return {
        abortedMultipartUploads,
        deletedSessions,
        // Retained for response compatibility. Finalized media may be referenced
        // from post bodies without a `media.post_id`, so upload cleanup must not
        // infer liveness from attachment state.
        deletedOrphanMedia: 0,
        purgedStorageObjects,
        // A short read on both lists means nothing was left behind this batch.
        done: expiredSessions.length < limit && purgedStorageObjects < limit,
      };
    },
  };
}
