/**
 * The composer's backups in `localStorage`.
 *
 * Work that was never sent lives under one key, shared by new posts and
 * replies. A post the server knows, or was asked to save, has a key of its
 * own: starting another post can't write over it, and an upload that finishes
 * after the composer closed still knows which backup it belongs to.
 */

import type { JSONContent } from "@tiptap/core";
import type {
  LocalDraft,
  LocalDraftMedia,
} from "./components/compose-types.js";

const UNSENT_KEY = "jant:compose-draft";
const POST_KEY_PREFIX = "jant:compose-edit:";

/** How long a backup is put back by itself. An older one is left in place. */
export const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * The key a backup is stored under.
 *
 * @param postId - The post it belongs to, or null for work never sent
 * @returns The `localStorage` key
 * @example
 * draftStorageKey(null); // "jant:compose-draft"
 */
export function draftStorageKey(postId: string | null): string {
  return postId ? POST_KEY_PREFIX + postId : UNSENT_KEY;
}

function readDraft(key: string): LocalDraft | null {
  try {
    const raw = globalThis.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as LocalDraft) : null;
  } catch {
    // Unreadable is not the same as absent; whoever restores it says so.
    return null;
  }
}

/**
 * Change a post's backup in place. Does nothing when there is none.
 *
 * @param postId - The post the backup belongs to
 * @param change - Edits the draft it is handed
 * @example
 * updateStoredDraft(id, (draft) => { draft.slug = "hello"; });
 */
export function updateStoredDraft(
  postId: string,
  change: (draft: LocalDraft) => void,
): void {
  const key = draftStorageKey(postId);
  const draft = readDraft(key);
  if (!draft) return;
  change(draft);
  try {
    globalThis.localStorage.setItem(key, JSON.stringify(draft));
  } catch (error) {
    // eslint-disable-next-line no-console -- the copy already there still stands; say why it is out of date
    console.warn("[jant] compose draft could not be updated", error);
  }
}

/**
 * Drop a post's backup.
 *
 * @param postId - The post it belongs to, or null for work never sent
 */
export function removeStoredDraft(postId: string | null): void {
  try {
    globalThis.localStorage.removeItem(draftStorageKey(postId));
  } catch {
    // Storage unavailable, so there is nothing to drop.
  }
}

/** The single post, or each post of a Thread, that a backup holds. */
function draftPosts(draft: LocalDraft) {
  return draft.threadItems?.length ? draft.threadItems : [draft];
}

/**
 * Add a finished upload to a post's backup, so restoring it doesn't send the
 * file again.
 *
 * @param postId - The post the backup belongs to
 * @param media - The uploaded file, under the attachment's client ID
 * @example
 * recordStoredUpload(postId, { clientId, mediaId, url, mimeType });
 */
export function recordStoredUpload(
  postId: string,
  media: LocalDraftMedia,
): void {
  updateStoredDraft(postId, (draft) => {
    const post = draftPosts(draft).find((item) =>
      item.attachmentOrder?.includes(media.clientId),
    );
    if (!post) return;
    post.mediaAttachments = [
      ...(post.mediaAttachments ?? []).filter(
        (item) => item.clientId !== media.clientId,
      ),
      media,
    ];
  });
}

/**
 * Point an inline image in a post's backup at its uploaded file.
 *
 * @param postId - The post the backup belongs to
 * @param from - The placeholder address it was written with
 * @param to - The uploaded file's address
 */
export function replaceStoredImage(
  postId: string,
  from: string,
  to: string,
): void {
  const visit = (node: JSONContent | null) => {
    if (!node) return;
    if (node.type === "image" && node.attrs?.src === from) node.attrs.src = to;
    node.content?.forEach(visit);
  };
  updateStoredDraft(postId, (draft) => {
    for (const post of draftPosts(draft)) visit(post.bodyJson);
  });
}

/**
 * The newest post that was sent from the new-post composer and never finished.
 *
 * @param options - `replyToId` narrows it to replies to that post; `skip`
 *   leaves out posts still being saved
 * @returns The post's ID, or null
 * @example
 * findUnfinishedPost({ skip: isPostBeingSaved });
 */
export function findUnfinishedPost(options: {
  replyToId?: string;
  skip: (postId: string) => boolean;
}): string | null {
  let newest: { id: string; savedAt: number } | null = null;
  try {
    for (let i = 0; i < globalThis.localStorage.length; i++) {
      const key = globalThis.localStorage.key(i);
      if (!key?.startsWith(POST_KEY_PREFIX)) continue;
      const draft = readDraft(key);
      const id = draft?.newPostId;
      if (!draft || !id || options.skip(id)) continue;
      if (Date.now() - draft.savedAt > DRAFT_MAX_AGE_MS) continue;
      if (
        options.replyToId !== undefined &&
        draft.replyToId !== options.replyToId
      ) {
        continue;
      }
      if (!newest || draft.savedAt > newest.savedAt) {
        newest = { id, savedAt: draft.savedAt };
      }
    }
  } catch {
    return null;
  }
  return newest?.id ?? null;
}
