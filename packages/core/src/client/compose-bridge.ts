/**
 * Compose Bridge
 *
 * Handles server communication between the Lit compose dialog and the server.
 * Manages file uploads, deferred submit flow, and toast notifications.
 */

import type { JSONContent } from "@tiptap/core";
import type { ComposeSubmitDetail } from "./components/compose-types.js";
import type { ComposeAttachment } from "./components/compose-types.js";
import type { ComposeSubmitAttachment } from "./components/compose-types.js";
import type { LocalDraftMedia } from "./components/compose-types.js";
import type { JantComposeDialog } from "./components/jant-compose-dialog.js";
import type { JantComposeEditor } from "./components/jant-compose-editor.js";
import type { PostAttachmentInput } from "../types.js";
import { AudioProcessor } from "./audio-processor.js";
import { ImageProcessor } from "./image-processor.js";
import { VideoProcessor } from "./video-processor.js";
import { extractAudioWaveform } from "./audio-waveform.js";
import {
  showToast,
  showToastWithAction,
  type ToastAction,
  showPersistentToast,
  updateToast,
  dismissToast,
  replaceWithAutoClose,
  replaceWithAutoCloseAction,
  queueToastForNextPage,
} from "./toast.js";
import {
  refreshPostCardView,
  refreshPostPageView,
  refreshTimelineThreadView,
} from "./post-refresh.js";
import { getJsonString, readErrorMessage, readJsonObject } from "./json.js";
import { uploadViaSession } from "./upload-session.js";
import type { UploadSessionResult } from "./upload-session.js";
import { publicPath } from "./runtime-paths.js";
import { tiptapJsonToMarkdown } from "../lib/tiptap-to-markdown.js";
import { getMediaCategory, sniffImageMimeType } from "../lib/upload.js";
import {
  pendingInlineImages,
  resolveInlineImageUrls,
  withoutLocalImages,
} from "./tiptap/inline-image-upload.js";
import { createEntityId } from "../lib/ids.js";
import { MAX_MEDIA_ATTACHMENTS } from "../types/constants.js";
import {
  recordStoredUpload,
  removeStoredDraft,
  replaceStoredImage,
} from "./compose-draft-storage.js";
import {
  beginSubmission,
  hasActiveSubmissions,
  type PendingUploads,
} from "./compose-submissions.js";

/**
 * Browsers refuse a `keepalive` request once those in flight pass 64 KB
 * together, and a refused one looks like a lost connection.
 */
const KEEPALIVE_MAX_BYTES = 30_000;

/** Longer than a closing page keeps running once its requests are cut off. */
const PAGE_CLOSE_MS = 1000;

/**
 * Wait until a failure can be told from the page closing.
 *
 * Closing a page fails its running requests, and its script can still see that
 * happen. Acting on it would file the post as a draft without the files that
 * were cut off and drop the backup that knows about them. A page that is gone
 * never gets past this.
 */
function pageStillOpen(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, PAGE_CLOSE_MS));
}

/**
 * POST a compose payload, treating a dropped connection as a failed response.
 *
 * A publish that never reaches the server and a publish the server rejects are
 * the same event to the author: the post did not go up. Letting `fetch` reject
 * here would send only one of them down the recovery path, so the request that
 * failed hardest — no connection at all — would be the one that skipped saving
 * a draft.
 *
 * @param url - Compose endpoint to post to
 * @param body - Request body, already serialized
 * @param method - HTTP method, defaulting to POST
 * @param options.outlivePage - Let a short request finish after the page is gone
 * @returns The response, or null when the request never completed
 * @example
 * const res = await postCompose("/compose/thread", JSON.stringify(threadBody));
 * if (!res?.ok) await saveAsDraftInstead();
 */
async function postCompose(
  url: string,
  body: string,
  method = "POST",
  options: { outlivePage?: boolean } = {},
): Promise<globalThis.Response | null> {
  try {
    return await fetch(url, {
      method,
      ...(options.outlivePage &&
        new Blob([body]).size <= KEEPALIVE_MAX_BYTES && { keepalive: true }),
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body,
    });
  } catch {
    if (options.outlivePage) await pageStillOpen();
    return null;
  }
}

/**
 * What to tell the author when a compose request did not land.
 *
 * Prefers the server's own words, because it knows what was wrong with the
 * post. A request that never completed has no words of its own, so it says so
 * — "no connection" and "the server refused this" call for different next
 * steps from the author.
 *
 * @param res - The response, or null when the request never completed
 * @param labels - Composer labels, absent before the element has upgraded
 * @returns A message ready to show in a toast
 * @example
 * await handleSubmitError(await submitErrorMessage(res, labels));
 */
async function submitErrorMessage(
  res: globalThis.Response | null,
  labels: JantComposeDialog["labels"] | undefined,
): Promise<string> {
  if (!res) {
    return (
      labels?.publishFailedOffline ?? "Couldn't reach the server. Try again."
    );
  }
  const data = await readJsonObject(res);
  return (
    getJsonString(data, "error") ??
    labels?.publishFailed ??
    "Couldn't publish. Try again."
  );
}

/** Parse a post body, or null when it is empty or not a document. */
function parseBody(body: string): JSONContent | null {
  try {
    return body ? (JSON.parse(body) as JSONContent) : null;
  } catch {
    return null;
  }
}

/**
 * A body with its inline images settled: uploaded ones at their stored
 * address, and the ones only this page could show taken out.
 *
 * Call it when the post is sent, not once its files are up: an upload can only
 * be looked up while it is running.
 */
async function settleInlineImages(body: string): Promise<string> {
  const doc = parseBody(body);
  if (!doc || !body.includes('"image"')) return body;
  const resolved = await resolveInlineImageUrls(doc);
  const kept = resolved && withoutLocalImages(resolved);
  return kept ? JSON.stringify(kept) : "";
}

/** A body as it can be saved before its inline images are up. */
function bodyWithoutPendingImages(body: string): string {
  const doc = parseBody(body);
  if (!doc || !body.includes('"image"')) return body;
  const kept = withoutLocalImages(doc, ["blob:", "data:"]);
  return kept ? JSON.stringify(kept) : "";
}

function getComposeEditorFromEventTarget(
  target: globalThis.EventTarget | null,
): JantComposeEditor | null {
  return target instanceof globalThis.Element
    ? (target.closest("jant-compose-editor") as JantComposeEditor | null)
    : null;
}

function getComposeDialogFromEventTarget(
  target: globalThis.EventTarget | null,
): JantComposeDialog | null {
  return target instanceof globalThis.Element
    ? (target.closest("jant-compose-dialog") as JantComposeDialog | null)
    : null;
}

async function refreshReplyTarget(
  detail: ComposeSubmitDetail,
): Promise<boolean> {
  if (!detail.replyRefreshKind || !detail.replyRefreshId) {
    return false;
  }

  if (detail.replyRefreshKind === "timeline-item") {
    return refreshTimelineThreadView(
      detail.replyThreadRootId ?? detail.replyRefreshId,
    );
  }

  if (detail.replyRefreshKind === "post-view") {
    return refreshPostPageView(detail.replyRefreshId);
  }

  return refreshPostCardView(detail.replyRefreshId);
}

// ── Upload manager ──────────────────────────────────────────────────

/** Track in-flight upload promises keyed by clientId */
const uploadPromises = new Map<string, Promise<string | null>>();

/** Track attachments removed while their upload is still in flight */
const removedClientIds = new Set<string>();

/**
 * Track upload-phase progress (0..1) per clientId for live toast aggregation.
 * Populated only during the actual byte-upload phase — processing/transcoding
 * progress is intentionally excluded so the percentage doesn't reset mid-flight.
 */
const uploadProgress = new Map<string, number>();

/** What a submission's progress toast reads its text from. */
interface UploadToast {
  id: string;
  clientIds: string[];
  /** Inline images report no progress, only that they are not done. */
  inlineImagesPending: boolean;
  uploadingMsg: string;
  /** Said once every file is up and the post itself is still being saved. */
  finishingMsg: string;
}

const uploadToasts = new Set<UploadToast>();

function refreshUploadToasts() {
  for (const toast of uploadToasts) {
    const progress = toast.clientIds.map((id) =>
      Math.min(1, Math.max(0, uploadProgress.get(id) ?? 0)),
    );
    const total = progress.reduce((sum, value) => sum + value, 0);
    let message = toast.uploadingMsg;
    if (total < progress.length) {
      message += ` ${Math.floor((total / progress.length) * 100)}%`;
    } else if (!toast.inlineImagesPending) {
      message = toast.finishingMsg;
    }
    updateToast(toast.id, message);
  }
}

/**
 * Track completed upload results by clientId.
 *
 * By the time the user submits, a finished upload's promise has been deleted
 * from `uploadPromises`, so the deferred handler can't look it up. This map
 * provides a fallback: we record the result here as soon as any upload
 * succeeds, and `buildRequestAttachments` reads it when `attachment.mediaId`
 * is null and the clientId isn't in `uploadPromises`.
 *
 * The full result (not just the id) is kept so a failed publish can restore
 * uploaded attachments into the reopened compose dialog.
 */
const completedUploads = new Map<string, UploadSessionResult>();

/** Why an upload failed, for an attachment put back in the composer. */
const failedUploads = new Map<string, string>();

/** Attachments of posts being saved, with the backup each is written into. */
const submittedAttachments = new Map<
  string,
  { postId: string; attachment: ComposeAttachment }
>();

/**
 * Write a finished upload into its post's backup. The composer does this for
 * an attachment it still shows; after a post is sent nothing else would, and a
 * page closed before the last file is up would lose the ones before it.
 */
function backUpFinishedUpload(clientId: string, result: UploadSessionResult) {
  const submitted = submittedAttachments.get(clientId);
  if (!submitted) return;
  const { attachment, postId } = submitted;
  recordStoredUpload(postId, {
    clientId,
    mediaId: result.id,
    url: result.url,
    mimeType: result.mimeType,
    name: result.originalName || undefined,
    alt: attachment.alt || undefined,
    summary: attachment.summary,
    chars: attachment.chars,
  });
}

/**
 * The editor holding an attachment now.
 *
 * Entering or leaving thread mode renders the post in a new editor element,
 * which takes the attachments over from the one it replaced. An upload that
 * outlives the swap has to follow the attachment: reporting to the editor it
 * started in leaves the new one showing "uploading" forever, never showing an
 * error, and keeping the finished file out of the local draft. Until a
 * connected editor holds the attachment — the moment between the swap and the
 * handover — the starting editor is still the one with the latest copy.
 *
 * @param started - The editor the upload was started from
 * @param clientId - The attachment's client-side id
 * @returns The editor to report progress and status to
 */
function attachmentOwner(
  started: JantComposeEditor | null,
  clientId: string,
): JantComposeEditor | null {
  if (!started || started.isConnected) return started;
  const editors = document.querySelectorAll<JantComposeEditor>(
    "jant-compose-editor",
  );
  for (const editor of editors) {
    if (editor.hasAttachment(clientId)) return editor;
  }
  return started;
}

/**
 * Quickly grab the very first decoded frame of a video as a small poster.
 * Uses a 3s timeout — returns null on any failure so callers don't stall.
 */
function captureQuickPoster(file: File): Promise<Blob | null> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => {
      cleanup();
      resolve(null);
    }, 3000);

    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "auto";

    function cleanup() {
      clearTimeout(timeout);
      video.removeAttribute("src");
      video.load();
      URL.revokeObjectURL(url);
    }

    video.onloadeddata = () => {
      try {
        const w = video.videoWidth;
        const h = video.videoHeight;
        if (!w || !h) {
          cleanup();
          resolve(null);
          return;
        }
        const scale = Math.min(640 / w, 1);
        const pw = Math.round(w * scale);
        const ph = Math.round(h * scale);
        const canvas = document.createElement("canvas");
        canvas.width = pw;
        canvas.height = ph;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          cleanup();
          resolve(null);
          return;
        }
        ctx.drawImage(video, 0, 0, pw, ph);
        canvas.toBlob(
          (blob) => {
            cleanup();
            resolve(blob);
          },
          "image/webp",
          0.6,
        );
      } catch {
        cleanup();
        resolve(null);
      }
    };

    video.onerror = () => {
      cleanup();
      resolve(null);
    };

    video.src = url;
  });
}

/** Bytes that settle whether a file is HEIC: the `ftyp` box and its brand. */
const HEIC_SNIFF_BYTES = 12;

/**
 * Whether the file's bytes say HEIC/HEIF, whatever its name or type claims.
 * Reads the header only — the decoder's own check pulled the whole file into
 * memory to look at four bytes of it.
 */
async function isHeicFile(file: File): Promise<boolean> {
  const head = await file.slice(0, HEIC_SNIFF_BYTES).arrayBuffer();
  return sniffImageMimeType(new Uint8Array(head)) === "image/heic";
}

/**
 * Upload a single file: process locally, then send it through the upload
 * session API so the backend can choose relay vs direct transport.
 * Returns the mediaId on success, null on failure.
 */
async function uploadFile(
  file: File,
  clientId: string,
  editor: JantComposeEditor | null,
): Promise<string | null> {
  const owner = () => attachmentOwner(editor, clientId);
  // Capture cheap metadata up-front so we can release `file` (the original
  // potentially-huge blob) as soon as transcoding finishes. On iOS Safari
  // holding a 300MB+ source blob alongside the transcoded output, upload
  // chunks, and decoder buffers can push the tab past the per-process
  // memory cap and get it silently reloaded mid-publish.
  const fileType = file.type;
  const fileName = file.name;
  failedUploads.delete(clientId);
  uploadProgress.set(clientId, 0);
  try {
    let toUpload: File;
    let width: number | undefined;
    let height: number | undefined;
    let durationSeconds: number | undefined;
    let blurhash: string | undefined;
    let waveform: string | undefined;
    let poster: Blob | undefined;

    if (fileType.startsWith("video/")) {
      // Video: transcode with mediabunny (requires WebCodecs)
      if (!VideoProcessor.isSupported()) {
        owner()?.updateAttachmentStatus(
          clientId,
          "error",
          null,
          "Your browser doesn't support video processing. Use Chrome or Edge to upload videos.",
        );
        return null;
      }

      // Capture the first frame quickly so Safari shows a preview while
      // the heavy transcoding runs. Chrome shows it natively via
      // <video preload="metadata">, Safari does not. Kept, rather than shown
      // and dropped: it is also the fallback for the upload below, so the
      // card and the stored media can never disagree about having a poster.
      const quickPoster = captureQuickPoster(file)
        .then((blob) => {
          if (blob) owner()?.updateAttachmentPoster(clientId, blob);
          return blob;
        })
        .catch(() => null);

      owner()?.updateAttachmentStatus(clientId, "processing", null, null);
      const result = await VideoProcessor.processToFile(file, (progress) => {
        owner()?.updateAttachmentProgress(clientId, progress);
      });
      toUpload = result.file;
      // Drop the original blob ref now that we have the transcoded output.
      file = null as unknown as File;
      width = result.width;
      height = result.height;
      durationSeconds = result.durationSeconds;
      blurhash = result.blurhash;
      // The probe's poster is the better one — a frame from a tenth of the way
      // in, at full decode quality. Falling back to the quick one costs a
      // slightly worse still; not falling back costs a thumbnail entirely, on
      // exactly the files whose frames the probe could not read.
      poster = result.poster ?? (await quickPoster) ?? undefined;
      if (poster) {
        owner()?.updateAttachmentPoster(clientId, poster);
      }
    } else if (fileType.startsWith("audio/")) {
      // Audio: transcode to AAC (.m4a) (requires WebCodecs)
      if (!AudioProcessor.isSupported()) {
        owner()?.updateAttachmentStatus(
          clientId,
          "error",
          null,
          "Your browser doesn't support audio processing. Use Chrome or Edge to upload audio.",
        );
        return null;
      }

      // Extract waveform from the original file before AudioProcessor runs
      try {
        waveform = await extractAudioWaveform(file);
      } catch {
        // Waveform extraction is best-effort
      }

      owner()?.updateAttachmentStatus(clientId, "processing", null, null);
      const result = await AudioProcessor.processToFile(file, (progress) => {
        owner()?.updateAttachmentProgress(clientId, progress);
      });
      toUpload = result.file;
      file = null as unknown as File;
    } else if (
      fileType.startsWith("image/") ||
      /\.heic$/i.test(fileName) ||
      /\.heif$/i.test(fileName)
    ) {
      // Image: convert HEIC/HEIF if needed, then resize + convert to WebP
      let imageFile = file;
      try {
        if (await isHeicFile(imageFile)) {
          // heic-to carries libheif — a 3MB chunk — so it is fetched for a
          // file whose bytes say HEIC, not for every photo on the off chance.
          const { heicTo } = await import("heic-to");
          owner()?.updateAttachmentStatus(clientId, "processing", null, null);
          const blob = await heicTo({
            blob: imageFile,
            type: "image/jpeg",
            quality: 0.92,
          });
          imageFile = new File([blob], fileName.replace(/\.heic$/i, ".jpg"), {
            type: "image/jpeg",
          });
          owner()?.updateAttachmentPreview(clientId, imageFile);
        }
        const result = await ImageProcessor.processToFile(imageFile);
        toUpload = result.file;
        width = result.width;
        height = result.height;
        blurhash = result.blurhash;
        file = null as unknown as File;
        imageFile = null as unknown as File;
      } catch {
        owner()?.removeAttachment(clientId);
        uploadProgress.set(clientId, 1);
        showToast("Image format not supported.", "error");
        return null;
      }
    } else {
      toUpload = file;
    }

    // Update status to uploading
    owner()?.updateAttachmentStatus(clientId, "uploading", null, null);

    // Text attachments keep summary/chars in the media record. This covers
    // plain text-file uploads (.md, .txt, .csv). Jant-composed rich text
    // attachments do not go through this upload path — they are sent as
    // markdown via the compose API and materialized by `createTextAttachment`.
    let summary: string | undefined;
    let chars: number | undefined;
    const category = getMediaCategory(fileType);
    if (category === "text") {
      try {
        const textContent = await toUpload.text();
        const trimmed = textContent.replace(/\s+/g, " ").trim();
        chars = textContent.length;
        summary =
          trimmed.length <= 100 ? trimmed : trimmed.slice(0, 100) + "\u2026";
      } catch {
        // Ignore — summary is optional
      }
    }

    const result = await uploadViaSession(
      toUpload,
      {
        width,
        height,
        durationSeconds,
        blurhash,
        waveform,
        poster,
        summary,
        chars,
      },
      (progress) => {
        owner()?.updateAttachmentProgress(clientId, progress);
        uploadProgress.set(clientId, progress);
        refreshUploadToasts();
      },
    );

    uploadProgress.set(clientId, 1);
    refreshUploadToasts();
    owner()?.updateAttachmentStatus(
      clientId,
      "done",
      result.id,
      null,
      result.url,
    );
    completedUploads.set(clientId, result);
    backUpFinishedUpload(clientId, result);
    return result.id;
  } catch (error) {
    // Settled, so the files still going can reach 100%.
    uploadProgress.set(clientId, 1);
    refreshUploadToasts();
    const message = error instanceof Error ? error.message : "Upload failed";
    failedUploads.set(clientId, message);
    owner()?.updateAttachmentStatus(clientId, "error", null, message);
    // Error is shown on the attachment thumbnail; only toast when there's no editor context.
    if (!editor) showToast(message, "error");
    return null;
  }
}

// ── Attachment removal handler ───────────────────────────────────────

document.addEventListener("jant:attachment-removed", (e: Event) => {
  const { clientId, mediaId, persisted } = (
    e as CustomEvent<{
      clientId: string;
      mediaId: string | null;
      persisted: boolean;
    }>
  ).detail;

  completedUploads.delete(clientId);

  // Part of the post being edited: saving the edit deletes it, and
  // discarding the edit has to keep it.
  if (persisted) return;

  if (mediaId) {
    // Upload already finished — fire-and-forget delete
    fetch(publicPath(`/api/media/${mediaId}`), { method: "DELETE" }).catch(
      () => {},
    );
  } else {
    // Upload still in flight — mark for cleanup after it finishes
    removedClientIds.add(clientId);
  }
});

// ── File selection handler ──────────────────────────────────────────

document.addEventListener("jant:files-selected", (e: Event) => {
  const event = e as CustomEvent<{
    files: { file: File; clientId: string }[];
  }>;
  const editor = getComposeEditorFromEventTarget(event.target);

  for (const { file, clientId } of event.detail.files) {
    const promise = uploadFile(file, clientId, editor).then((mediaId) => {
      // If the attachment was removed while uploading, delete it immediately
      if (removedClientIds.has(clientId)) {
        removedClientIds.delete(clientId);
        if (mediaId) {
          fetch(publicPath(`/api/media/${mediaId}`), {
            method: "DELETE",
          }).catch(() => {});
        }
        return null;
      }
      return mediaId;
    });
    uploadPromises.set(clientId, promise);
    promise.finally(() => uploadPromises.delete(clientId));
  }
});

// ── Posters for videos uploaded without one ─────────────────────────

/** Media this page has already tried to give a poster, so it tries once. */
const posterBackfills = new Set<string>();

interface MissingPoster {
  clientId: string;
  mediaId: string;
  /** Where the clip is stored */
  url: string;
}

/**
 * Make a poster for an uploaded clip that has none, store it on the media,
 * and show it on the attachment card. Nothing here is the author's doing, so
 * a failure stays in the console: the clip keeps the frame readers' browsers
 * draw for it.
 */
async function backfillVideoPoster(
  item: MissingPoster,
  editor: JantComposeEditor | null,
): Promise<void> {
  try {
    const poster = await VideoProcessor.extractPosterFromUrl(item.url);
    if (!poster) return;

    const response = await fetch(
      publicPath(`/api/media/${item.mediaId}/poster`),
      {
        method: "PUT",
        headers: { "Content-Type": poster.type || "image/webp" },
        body: poster,
      },
    );
    if (!response.ok) {
      throw new Error(
        await readErrorMessage(response, "Failed to upload poster"),
      );
    }
    attachmentOwner(editor, item.clientId)?.updateAttachmentPoster(
      item.clientId,
      poster,
    );
  } catch (error) {
    // eslint-disable-next-line no-console -- a background repair failing is silent by design; say so
    console.warn("[jant] poster for an uploaded video failed", error);
  }
}

document.addEventListener("jant:video-posters-missing", (e: Event) => {
  const event = e as CustomEvent<{ attachments: MissingPoster[] }>;
  const editor = getComposeEditorFromEventTarget(event.target);

  for (const item of event.detail.attachments) {
    if (posterBackfills.has(item.mediaId)) continue;
    posterBackfills.add(item.mediaId);
    void backfillVideoPoster(item, editor);
  }
});

// ── Submit handler ──────────────────────────────────────────────────

/** Build the JSON body for both create and update requests */
function buildPostBody(
  detail: ComposeSubmitDetail,
  attachments: PostAttachmentInput[],
) {
  const isQuote = detail.format === "quote";
  const isLink = detail.format === "link";
  const isEdit = !!detail.editPostId;
  const optionalTextValue = (value: string) => value || undefined;
  const nullableTextValue = (value: string) => value || null;

  return {
    format: detail.format,
    title: !isQuote
      ? isEdit
        ? nullableTextValue(detail.title)
        : optionalTextValue(detail.title)
      : undefined,
    body: isEdit
      ? nullableTextValue(detail.body)
      : optionalTextValue(detail.body),
    url: isLink
      ? isEdit
        ? nullableTextValue(detail.url)
        : optionalTextValue(detail.url)
      : isEdit
        ? null
        : undefined,
    sourceName: isQuote
      ? isEdit
        ? nullableTextValue(detail.quoteAuthor)
        : optionalTextValue(detail.quoteAuthor)
      : undefined,
    sourceUrl: isQuote
      ? isEdit
        ? nullableTextValue(detail.url)
        : optionalTextValue(detail.url)
      : undefined,
    quoteText: isQuote
      ? isEdit
        ? nullableTextValue(detail.quoteText)
        : optionalTextValue(detail.quoteText)
      : isEdit
        ? null
        : undefined,
    slug: detail.slug || undefined,
    status: detail.status,
    publishedAt: detail.status === "published" ? detail.publishedAt : undefined,
    visibility: detail.visibility || undefined,
    rating: isEdit
      ? detail.rating > 0
        ? detail.rating
        : null
      : detail.rating || undefined,
    // Reply creation and Child edits must not reorganize their existing
    // Thread as a side effect. Collection management stays on Thread-level
    // organization surfaces; JSON.stringify omits this undefined field.
    collectionIds: detail.replyToId ? undefined : detail.collectionIds,
    // An edit sends the whole list, empty included: the server removes what
    // the list leaves out, which is how an attachment the post already had
    // comes off it. Omitted, it would leave them all as they were.
    attachments: isEdit || attachments.length > 0 ? attachments : undefined,
    replyToId: detail.replyToId || undefined,
    quietReply: detail.quietReply || undefined,
    // Absent means the author left the language to detection; the server runs
    // the same detector against the final text.
    language: detail.language || undefined,
    // A translation group is only ever minted on create — an edit that carried
    // this would silently regroup an existing post.
    translationOfId: isEdit ? undefined : detail.translationOfId || undefined,
  };
}

function hasAttachedTextChanged(
  attachment: Extract<ComposeSubmitAttachment, { type: "text" }>,
): boolean {
  return (
    JSON.stringify(attachment.bodyJson) !==
    JSON.stringify(attachment.originalBodyJson ?? null)
  );
}

function buildRequestAttachments(
  detail: ComposeSubmitDetail,
  pendingMediaIds: Map<string, string>,
): PostAttachmentInput[] {
  const requestAttachments: PostAttachmentInput[] = [];

  for (const attachment of detail.attachments) {
    if (attachment.type === "media") {
      const mediaId =
        attachment.mediaId ??
        pendingMediaIds.get(attachment.clientId) ??
        completedUploads.get(attachment.clientId)?.id;
      if (!mediaId) continue;

      requestAttachments.push({
        type: "media",
        mediaId,
        alt: attachment.alt,
      });
      continue;
    }

    if (attachment.mediaId && !hasAttachedTextChanged(attachment)) {
      requestAttachments.push({
        type: "media",
        mediaId: attachment.mediaId,
      });
      continue;
    }

    requestAttachments.push({
      type: "text",
      contentFormat: "markdown",
      content: tiptapJsonToMarkdown(JSON.stringify(attachment.bodyJson)),
      summary: attachment.summary,
    });
  }

  return requestAttachments;
}

// ── Submit ──────────────────────────────────────────────────────────

interface DeferredDetail extends ComposeSubmitDetail {
  pendingAttachments: ComposeAttachment[];
}

interface SavedPost {
  status: string | null;
  slug: string | null;
}

/** Read a post back, to learn whether a save whose answer was lost arrived. */
async function findPost(postId: string): Promise<SavedPost | null> {
  try {
    const res = await fetch(publicPath(`/api/posts/${postId}`));
    if (!res.ok) return null;
    const data = await readJsonObject(res);
    return {
      status: getJsonString(data, "status") ?? null,
      slug: getJsonString(data, "slug") ?? null,
    };
  } catch {
    return null;
  }
}

/**
 * The attachments of an edit whose files are still uploading, or undefined to
 * leave the post's own as they are.
 *
 * Attached text is writing, so what changed in it goes up with the rest. Files
 * wait: new ones are not there yet, and one the author took off stays until
 * its replacement can be saved with it.
 */
function attachmentsForTextSave(
  detail: ComposeSubmitDetail,
): PostAttachmentInput[] | undefined {
  const changed = detail.attachments.filter(
    (item) =>
      item.type === "text" && (!item.mediaId || hasAttachedTextChanged(item)),
  );
  if (!detail.serverPost || changed.length === 0) return undefined;

  const inputs = buildRequestAttachments(
    { ...detail, attachments: changed },
    new Map(),
  );
  const rewritten = new Map(
    changed.map((item, index) => [item.mediaId, inputs[index]]),
  );
  const list = [
    ...detail.serverPost.attachmentIds.map(
      (mediaId) =>
        rewritten.get(mediaId) ?? { type: "media" as const, mediaId },
    ),
    ...inputs.filter((_, index) => !changed[index]?.mediaId),
  ];
  return list.length > MAX_MEDIA_ATTACHMENTS ? undefined : list;
}

let toastCount = 0;

/**
 * Save what the composer sent.
 *
 * With nothing left to upload this is one request. Otherwise it is two: the
 * text at once, then the files, and for a new post the publishing, when the
 * last upload has settled. The author can be gone by then, on a phone that
 * never asked, so the text must not wait for the files. A new post waits as a
 * draft, and readers never see it without them; an edited one shows its new
 * text early.
 *
 * @param detail - The post, or the posts of a Thread
 * @param composeEl - The composer it came from
 */
async function submitPost(
  detail: DeferredDetail,
  composeEl: JantComposeDialog | null,
): Promise<void> {
  const isPageMode = !!composeEl?.pageMode;
  const isDraftPreviewPage = !!document.querySelector("[data-preview-status]");
  const labels = composeEl?.labels;
  const publishedMsg = labels?.published ?? "Published!";
  const draftSavedMsg = labels?.draftSaved ?? "Draft saved.";

  const threadPosts =
    detail.threadPosts && detail.threadPosts.length >= 2
      ? detail.threadPosts
      : null;
  const posts: ComposeSubmitDetail[] = threadPosts ?? [detail];
  const { serverPost } = detail;

  const inlineImages = new Map(
    posts.flatMap((post) => [...pendingInlineImages(parseBody(post.body))]),
  );
  const hasPending =
    detail.pendingAttachments.length > 0 || inlineImages.size > 0;

  // A post that began in the new-post composer stays one while it is
  // unfinished, even once the server has it as a draft.
  const startedNew = !detail.editPostId || !!detail.newPostId;
  const postId =
    detail.editPostId ??
    detail.newPostId ??
    (hasPending ? createEntityId("post") : null);
  let savedPostId = detail.editPostId ?? null;
  const willPublish =
    detail.status === "published" && (startedNew || !!detail.draftSourceId);

  // ── Progress ─────────────────────────────────────────────────────

  // The composer closes the moment it dispatches, so this toast is the only
  // sign that work is still running. Uploads name themselves and grow a
  // percentage; everything else says what it is doing — a Link post can sit on
  // the server for seconds while its preview thumbnail is fetched and stored.
  let progressToastOpen = true;
  const toastId = document.getElementById("toast-compose-deferred")
    ? `compose-deferred-${++toastCount}`
    : "compose-deferred";
  const uploadToast: UploadToast = {
    id: toastId,
    clientIds: detail.pendingAttachments.map((a) => a.clientId),
    inlineImagesPending: inlineImages.size > 0,
    uploadingMsg: labels?.uploading ?? "Uploading...",
    finishingMsg: willPublish
      ? (labels?.publishing ?? "Publishing...")
      : (labels?.saving ?? "Saving..."),
  };
  showPersistentToast(toastId, uploadToast.finishingMsg, "progress");
  if (hasPending) {
    uploadToasts.add(uploadToast);
    refreshUploadToasts();
  }

  /**
   * Show a result toast. The first one takes over the progress toast in place;
   * a later message (a retry result, say) gets its own toast instead of
   * overwriting one that has not been read yet.
   */
  const toastMsg = (
    msg: string,
    type: "success" | "error" = "success",
    action?: ToastAction,
  ) => {
    uploadToasts.delete(uploadToast);
    if (!progressToastOpen) {
      if (action) showToastWithAction(msg, action, type);
      else showToast(msg, type);
      return;
    }
    progressToastOpen = false;
    if (action) replaceWithAutoCloseAction(toastId, msg, action, type);
    else replaceWithAutoClose(toastId, msg, type);
  };

  // ── Uploads ──────────────────────────────────────────────────────

  // Looked up now: one that finishes during the first save is gone from the
  // maps of running uploads by the time that save returns.
  const uploads = detail.pendingAttachments.map(({ clientId }) => ({
    clientId,
    done: uploadPromises.get(clientId) ?? Promise.resolve(null),
  }));
  const settledBodies = Promise.all(
    posts.map((post) => settleInlineImages(post.body)),
  );
  void settledBodies.then(() => {
    uploadToast.inlineImagesPending = false;
    refreshUploadToasts();
  });
  // One that keeps its original address loses nothing when copying it fails.
  const inlineImageFailed = Promise.allSettled(
    [...inlineImages].flatMap(([placeholder, stored]) =>
      placeholder.startsWith("blob:") ? [stored] : [],
    ),
  ).then((results) => results.some(({ status }) => status === "rejected"));
  if (postId) {
    for (const attachment of detail.pendingAttachments) {
      const { clientId } = attachment;
      submittedAttachments.set(clientId, { postId, attachment });
      // It may have finished between the composer's backup and now.
      const result = completedUploads.get(clientId);
      if (result) backUpFinishedUpload(clientId, result);
    }
    for (const [placeholder, stored] of inlineImages) {
      stored.then(
        (url) => replaceStoredImage(postId, placeholder, url),
        () => {},
      );
    }
  }

  const uploadsAsTheyStand: PendingUploads = () =>
    detail.pendingAttachments.map((attachment) => {
      const { clientId } = attachment;
      const result = completedUploads.get(clientId);
      if (result) {
        return {
          ...attachment,
          status: "done",
          mediaId: result.id,
          remoteUrl: result.url,
        };
      }
      return uploadPromises.has(clientId)
        ? { ...attachment, status: "uploading" }
        : {
            ...attachment,
            status: "error",
            error: failedUploads.get(clientId) ?? null,
          };
    });

  // ── Leaving, and being taken back ────────────────────────────────

  /** The author opened the post again; the composer finishes it from here. */
  let takenBack = false;
  let failed = false;
  /** The last request is out, so there is no stopping it. */
  let finishing = !hasPending;
  const endSubmission = beginSubmission({
    postId,
    takeBack: () => {
      if (finishing) return null;
      if (!failed) {
        takenBack = true;
        progressToastOpen = false;
        uploadToasts.delete(uploadToast);
        dismissToast(toastId);
      }
      return uploadsAsTheyStand;
    },
  });
  const leavePage = (go: () => void) => {
    // Saved, so the page may go without asking.
    endSubmission();
    if (isPageMode) composeEl?.preparePageLeave?.();
    go();
  };
  const goTo = (path: string, msg: string) => {
    queueToastForNextPage(msg, "success");
    leavePage(() => globalThis.location.assign(path));
  };
  /** Reload to show the result, unless the author is writing something else. */
  const reloadWith = (msg: string, action?: ToastAction) => {
    if (composeEl?.isOccupied?.()) {
      toastMsg(msg, "success", action);
      return;
    }
    queueToastForNextPage(msg, "success", action);
    leavePage(() => globalThis.location.reload());
  };
  const leavePageAfterConfirmSave = () => {
    if (!isPageMode || !composeEl) return false;
    if (!composeEl.consumePageLeaveRequest()) return false;
    leavePage(() =>
      globalThis.location.assign(composeEl.closeHref || publicPath("/")),
    );
    return true;
  };

  // ── Outcomes ─────────────────────────────────────────────────────

  const resetPageCompose = () => {
    if (!isPageMode || !composeEl) return;
    composeEl.reset();
    composeEl.updateComplete.then(() => {
      composeEl
        .querySelector<JantComposeEditor>("jant-compose-editor")
        ?.focusInput();
    });
  };
  const refreshComposeCollections = async () => {
    await composeEl?.refreshCollections();
  };
  /** The server has everything now. */
  const clearBackup = () => {
    if (!postId) composeEl?.clearLocalDraftFromStorage?.();
    // Opened again while the last request was out: the backup is in use.
    else if (composeEl?.holdsPost?.(postId)) return;
    else if (composeEl?.clearEditDraftFromStorage) {
      composeEl.clearEditDraftFromStorage(postId);
    } else removeStoredDraft(postId);
  };

  /**
   * Uploads that completed before the publish failed. The local draft's own
   * media snapshot misses uploads that finished after the dialog closed, so
   * the reopened compose merges these over it.
   */
  const collectRestorableMedia = (): LocalDraftMedia[] => {
    const media = new Map<string, LocalDraftMedia>();
    for (const post of posts) {
      for (const attachment of post.attachments) {
        const upload = completedUploads.get(attachment.clientId);
        if (attachment.type !== "media" || !upload) continue;
        media.set(attachment.clientId, {
          clientId: attachment.clientId,
          mediaId: upload.id,
          url: upload.url,
          mimeType: upload.mimeType,
          name: upload.originalName || undefined,
          alt: attachment.alt || undefined,
        });
      }
    }
    return [...media.values()];
  };

  const reopenCompose = async () => {
    if (!composeEl?.isConnected) return;

    if (!startedNew) {
      if (detail.draftSourceId) await composeEl.openDraft?.(postId ?? "");
      else await composeEl.openEdit?.(postId ?? "", { restoreToast: false });
      return;
    }

    const options = {
      restoreDraft: true,
      restoreToast: false,
      restoreMedia: collectRestorableMedia(),
      ...(postId && { unfinishedPostId: postId }),
    };
    if (detail.replyToId) {
      await composeEl.openReply?.(
        detail.replyToId,
        undefined,
        detail.replyThreadRootId,
        detail.replyRefreshKind && detail.replyRefreshId
          ? { kind: detail.replyRefreshKind, id: detail.replyRefreshId }
          : undefined,
        { ...options, initialFormat: detail.format },
      );
      return;
    }
    await composeEl.openNew?.(options);
  };
  const fail = async (message: string) => {
    failed = true;
    finishing = false;
    if (isPageMode && composeEl) composeEl.loading = false;
    // The backup still has this post. What the author is writing now goes first.
    else if (!composeEl?.isOccupied?.()) await reopenCompose();
    toastMsg(message, "error");
  };

  const showPublished = async (permalink?: string) => {
    clearBackup();
    if (isPageMode) {
      await refreshComposeCollections();
      resetPageCompose();
      toastMsg(publishedMsg);
      return;
    }
    if (!threadPosts && detail.replyToId) {
      await refreshComposeCollections();
      if (await refreshReplyTarget(detail)) {
        toastMsg(publishedMsg);
        return;
      }
    }
    // Reload the page so the timeline picks up the new post via a full
    // assembleTimeline() pass (correct thread previews, filters, etc.)
    reloadWith(
      publishedMsg,
      permalink
        ? { label: labels?.view ?? "View", href: permalink }
        : undefined,
    );
  };

  const showDraftSaved = async (msg: string) => {
    clearBackup();
    await refreshComposeCollections();
    if (!leavePageAfterConfirmSave()) resetPageCompose();
    toastMsg(msg);
    dispatchSubmitComplete(composeEl, "draft");
  };

  /** Not published as asked, but every bit of it is on the server. */
  const showKeptAsDraft = async (msg: string) => {
    clearBackup();
    await refreshComposeCollections();
    resetPageCompose();
    toastMsg(msg, "error");
  };

  const showEdited = async (slug?: string, status?: string) => {
    clearBackup();
    const nextStatus = status ?? detail.status;
    const newPath = slug
      ? publicPath(nextStatus === "draft" ? `/preview/${slug}` : `/${slug}`)
      : null;
    const msg =
      nextStatus === "draft"
        ? draftSavedMsg
        : detail.draftSourceId
          ? publishedMsg
          : (labels?.postUpdated ?? "Post updated.");

    // Draft preview pages cannot use the public post-view refresh endpoint.
    // Reload the authenticated preview so saved content stays visible.
    if (nextStatus === "draft") {
      if (isDraftPreviewPage) {
        goTo(newPath ?? globalThis.location.pathname, msg);
        return;
      }

      // Drafts opened from the compose panel stay in that workflow. The
      // completion event lets a pending "save and open drafts" action fetch
      // the updated list only after the write has finished.
      await refreshComposeCollections();
      toastMsg(msg);
      dispatchSubmitComplete(composeEl, "draft");
      return;
    }

    const editPostId = postId ?? "";
    const onPostPage =
      isPageMode ||
      !!document.querySelector(
        `[data-post-view][data-post-view-id="${editPostId}"]`,
      );
    if (onPostPage) {
      // On the post detail page: refresh or navigate if slug changed
      if (
        newPath &&
        newPath !== globalThis.location.pathname &&
        !composeEl?.isOccupied?.()
      ) {
        goTo(newPath, msg);
      } else if (await refreshPostPageView(editPostId)) {
        toastMsg(msg);
      } else if (isPageMode) {
        goTo(globalThis.location.pathname, msg);
      } else {
        reloadWith(msg);
      }
      return;
    }

    // On the timeline: try in-place refresh
    const threadRootId = document
      .querySelector<HTMLElement>(`article[data-post-id="${editPostId}"]`)
      ?.closest<HTMLElement>("[data-timeline-item]")?.dataset.threadRootId;
    const refreshed = threadRootId
      ? await refreshTimelineThreadView(threadRootId)
      : await refreshPostCardView(editPostId);
    if (refreshed) toastMsg(msg);
    else reloadWith(msg);
  };

  // ── Requests ─────────────────────────────────────────────────────

  const requestOptions = { outlivePage: hasPending };

  /** Send a Thread, replacing the version already saved under its ID. */
  const sendThread = (
    items: ComposeSubmitDetail[],
    status: "published" | "draft",
    bodies: string[],
    mediaIds: Map<string, string>,
    attachmentsPending?: true,
  ) =>
    postCompose(
      "/compose/thread",
      JSON.stringify({
        posts: items.map((post, index) => ({
          ...buildPostBody(
            { ...post, status, body: bodies[index] ?? "" },
            buildRequestAttachments(post, mediaIds),
          ),
          id: index === 0 ? (postId ?? undefined) : undefined,
          attachmentsPending,
        })),
        replaceThreadId: postId ?? undefined,
      }),
      "POST",
      requestOptions,
    );

  /** Save everything but the files still uploading. */
  const saveText = async (): Promise<globalThis.Response | null> => {
    if (threadPosts) {
      return sendThread(
        threadPosts,
        "draft",
        threadPosts.map((post) => bodyWithoutPendingImages(post.body)),
        new Map(),
        true,
      );
    }

    const body = bodyWithoutPendingImages(detail.body);
    if (!savedPostId) {
      const res = await postCompose(
        "/compose",
        JSON.stringify({
          ...buildPostBody(
            { ...detail, status: "draft", body },
            buildRequestAttachments(detail, new Map()),
          ),
          id: postId,
          attachmentsPending: true,
        }),
        "POST",
        requestOptions,
      );
      // Refused because it is there already, or answered too late to hear.
      if (res?.ok || !postId || !(await findPost(postId))) return res;
    }

    return postCompose(
      `/api/posts/${postId}`,
      JSON.stringify({
        ...buildPostBody(
          { ...detail, editPostId: postId ?? undefined, body },
          [],
        ),
        attachments: attachmentsForTextSave(detail),
        // A draft must not go out before its files.
        ...(serverPost?.status !== "published" && {
          status: undefined,
          publishedAt: undefined,
        }),
      }),
      "PUT",
      requestOptions,
    );
  };

  /** Save the single post in full, or what was left of it after its text. */
  const savePost = (
    status: "published" | "draft",
    body: string,
    mediaIds: Map<string, string>,
  ) => {
    const attachments = buildRequestAttachments(detail, mediaIds);
    const full = buildPostBody(
      { ...detail, editPostId: savedPostId ?? undefined, status, body },
      attachments,
    );
    if (!savedPostId) {
      return postCompose(
        "/compose",
        JSON.stringify({ ...full, id: postId ?? undefined }),
      );
    }
    const rest = {
      attachments,
      // Its images were left out of the first save.
      body:
        body === bodyWithoutPendingImages(detail.body) ? undefined : full.body,
      ...(serverPost?.status !== "published" && {
        status: full.status,
        publishedAt: full.publishedAt,
      }),
    };
    return postCompose(
      `/api/posts/${savedPostId}`,
      JSON.stringify(hasPending ? rest : full),
      "PUT",
      requestOptions,
    );
  };

  // ── The save itself ──────────────────────────────────────────────

  try {
    // An earlier try may have arrived without this browser hearing back.
    if (
      !savedPostId &&
      postId &&
      detail.newPostSentBefore &&
      (await findPost(postId))
    ) {
      savedPostId = postId;
    }

    if (hasPending && postId) {
      const res = await saveText();
      if (takenBack) return;
      if (!res?.ok) {
        await fail(await submitErrorMessage(res, labels));
        return;
      }
      savedPostId = postId;
      composeEl?.adoptSavedDraft?.(postId);
      // Whoever waits for the draft list can have it: the draft is in it.
      if (detail.status === "draft") dispatchSubmitComplete(composeEl, "draft");
    }

    const mediaIds = new Map<string, string>();
    let uploadsFailed = false;
    for (const { clientId, done } of uploads) {
      const mediaId = (await done) ?? completedUploads.get(clientId)?.id;
      if (mediaId) mediaIds.set(clientId, mediaId);
      else uploadsFailed = true;
    }
    const bodies = await settledBodies;
    if (await inlineImageFailed) uploadsFailed = true;
    if (uploadsFailed) await pageStillOpen();
    if (takenBack) return;

    if (uploadsFailed && !startedNew) {
      await fail(
        labels?.uploadFailedTextSaved ??
          "Some files didn't upload. Your text is saved. Retry the files, or remove them.",
      );
      return;
    }
    finishing = true;

    const save = (status: "published" | "draft") =>
      threadPosts
        ? sendThread(threadPosts, status, bodies, mediaIds)
        : savePost(status, bodies[0] ?? "", mediaIds);
    const status = uploadsFailed ? "draft" : detail.status;
    const res = await save(status);

    if (!res?.ok) {
      // The publish did not land — whether the server refused it or the
      // request never arrived. Unless it did, and only the answer was lost.
      if (!res && hasPending && postId && willPublish && !uploadsFailed) {
        const saved = await findPost(postId);
        if (saved?.status === "published") {
          await showPublished(
            saved.slug ? publicPath(`/${saved.slug}`) : undefined,
          );
          return;
        }
      }
      // Try to keep the work as a draft either way.
      const canKeepAsDraft =
        detail.status === "published" &&
        !uploadsFailed &&
        (startedNew || !!threadPosts);
      if (canKeepAsDraft && (await save("draft"))?.ok) {
        await showKeptAsDraft(
          labels?.publishFailedDraft ?? "Couldn't publish. Saved as draft.",
        );
        return;
      }
      await fail(await submitErrorMessage(res, labels));
      return;
    }

    if (uploadsFailed) {
      await showKeptAsDraft(
        labels?.uploadFailedDraft ?? "Some uploads failed. Saved as draft.",
      );
      return;
    }

    const data = await readJsonObject(res);
    const savedStatus = getJsonString(data, "status") ?? detail.status;
    const slug = getJsonString(data, "slug");
    const permalink =
      getJsonString(data, "permalink") ??
      (slug ? publicPath(`/${slug}`) : undefined);
    const msg = getJsonString(data, "toast") ?? draftSavedMsg;

    if (threadPosts && isDraftPreviewPage && detail.draftSourceId) {
      clearBackup();
      const { pathname } = globalThis.location;
      if (savedStatus === "published")
        goTo(permalink ?? pathname, publishedMsg);
      else goTo(pathname, msg);
    } else if (!threadPosts && (!startedNew || isDraftPreviewPage) && slug) {
      await showEdited(slug, savedStatus);
    } else if (!threadPosts && !startedNew) {
      await showEdited(undefined, savedStatus);
    } else if (savedStatus === "published") {
      await showPublished(permalink);
    } else {
      await showDraftSaved(msg);
    }
  } catch {
    await fail(await submitErrorMessage(null, labels));
  } finally {
    endSubmission();
    uploadToasts.delete(uploadToast);
    for (const { clientId } of uploads) submittedAttachments.delete(clientId);
  }
}

document.addEventListener("jant:compose-submit-deferred", (e: Event) => {
  const event = e as CustomEvent<DeferredDetail>;
  const composeEl =
    getComposeDialogFromEventTarget(event.target) ??
    (document.querySelector("jant-compose-dialog") as JantComposeDialog | null);
  void submitPost(event.detail, composeEl);
});

// Closing the tab stops the uploads. A phone may not ask, which is why the
// text is saved first and every finished file is written into the backup.
window.addEventListener("beforeunload", (e) => {
  if (!hasActiveSubmissions()) return;
  e.preventDefault();
  e.returnValue = "";
});

/**
 * Notify any interested listeners (e.g. the compose dialog waiting to open
 * its drafts panel) that a compose submission has finished writing to the
 * server. Dispatched on the compose element so it bubbles to the document.
 */
function dispatchSubmitComplete(
  composeEl: JantComposeDialog | null,
  status: "published" | "draft",
) {
  const target = composeEl ?? document;
  target.dispatchEvent(
    new CustomEvent("jant:compose-submit-complete", {
      bubbles: true,
      detail: { status },
    }),
  );
}
