/**
 * Compose Dialog Types
 *
 * Shared type definitions for jant-compose-dialog and jant-compose-editor
 * Lit Web Components, and the compose bridge script.
 */

import type { JSONContent } from "@tiptap/core";
import type { CollectionFormLabels } from "./collection-types.js";
import type { CodeBlockNodeLabels } from "../../lib/code-languages.js";
import type { DetailsCalloutLabels } from "../../lib/details-callout.js";
import type { TableControlLabels } from "../tiptap/table-control-labels.js";

export type ComposeFormat = "note" | "link" | "quote";

/**
 * What one composer row says about itself. An editor owns its fields, so it
 * owns these two answers too — the dialog reduces them over the rows it has
 * instead of reading editors back out of the DOM while it renders.
 */
export interface ComposeRowStatus {
  /** Anything worth keeping: the check behind "discard this?" and autosave. */
  hasContent: boolean;
  /** Enough to publish this row: its format's requirements met, fields valid. */
  publishable: boolean;
}

export interface ComposeAttachment {
  clientId: string;
  file: File;
  previewUrl: string;
  /**
   * Poster URL for video attachments, used as `<video poster>` so Safari shows
   * a preview frame (Chrome renders the first frame natively, Safari does not).
   * For new uploads this is a blob URL produced by `URL.createObjectURL`; for
   * edit mode it's the server-side poster URL.
   */
  posterUrl: string | null;
  status: "pending" | "processing" | "uploading" | "done" | "error";
  progress: number | null;
  mediaId: string | null;
  /**
   * Already attached to the post being edited. Removing it takes effect when
   * the edit is saved, which deletes the file then; until that, discarding the
   * edit has to bring it back, so it isn't deleted on the spot.
   */
  persisted: boolean;
  /**
   * Server URL of the uploaded file, set when the upload completes. Unlike
   * `previewUrl` (a blob URL revoked on editor reset) it stays valid, so
   * draft restore can rehydrate the attachment after the dialog closed.
   */
  remoteUrl: string | null;
  alt: string;
  error: string | null;
  /** Text content preview for text files (first ~100 chars) */
  summary: string | null;
  /** Character count of text content */
  chars: number | null;
}

export interface AttachedTextItem {
  clientId: string;
  bodyJson: JSONContent | null;
  /** Pre-rendered HTML from TipTap, used for preview on the public page */
  bodyHtml: string;
  summary: string;
  /** Set for already-persisted text media items (edit mode) */
  mediaId?: string;
  /** Snapshot from the persisted version, used to avoid rewriting unchanged text attachments */
  originalBodyJson?: JSONContent | null;
}

export interface DraftItem {
  id: string;
  slug: string;
  format: ComposeFormat;
  title: string | null;
  bodyText: string | null;
  bodyHtml: string | null;
  url: string | null;
  quoteText: string | null;
  replyToId: string | null;
  updatedAt: number;
  mediaAttachments: {
    id: string;
    previewUrl: string;
    alt: string | null;
    mimeType: string;
  }[];
}

/**
 * Snapshot of a media attachment whose upload completed. Stored in the local
 * draft (and passed by the bridge on failure restore) so uploaded images
 * survive a failed publish or a page reload — the bytes are already on the
 * server, only the reference needs restoring.
 */
export interface LocalDraftMedia {
  clientId: string;
  mediaId: string;
  url: string;
  mimeType: string;
  name?: string;
  alt?: string;
  summary?: string | null;
  chars?: number | null;
  /** See `ComposeAttachment.persisted`. */
  persisted?: boolean;
}

/**
 * Why a stored local draft did or did not reach the composer.
 *
 * Every exit from a restore leaves the composer looking the same — empty — so
 * without a reported reason there is nothing to inspect when an author asks
 * where their work went. `none` is the ordinary case (the composer opened and
 * there was simply no draft); every other non-`restored` value means bytes
 * existed and did not come back.
 */
export type DraftRestoreOutcome =
  | "restored"
  | "none"
  /** The composer is already committed to an edit or a server-side draft. */
  | "composer-busy"
  /** The composer already holds content a restore would overwrite. */
  | "composer-has-content"
  /** Stored, but not parseable as a draft. */
  | "unreadable"
  /** Older than the retention window. */
  | "expired"
  /** A reply draft belonging to a different parent post. */
  | "other-reply";

export interface LocalDraft {
  format: ComposeFormat;
  title: string;
  bodyJson: JSONContent | null;
  url: string;
  quoteText: string;
  quoteAuthor: string;
  slug: string;
  publishedAtInput?: string;
  publishedAtTimeMinutes?: number | null;
  visibility: ComposeVisibility;
  rating: number;
  showTitle: boolean;
  showRating: boolean;
  collectionIds: string[];
  replyToId: string | null;
  /** Whether a reply leaves its Thread where it is in Latest. */
  quietReply?: boolean;
  /**
   * Set once a new post has been sent: the ID it was sent under. The server
   * may have it as a draft, or may never have heard of it. Gone once the post
   * is an ordinary draft or a published one.
   */
  newPostId?: string;
  /** Language the author picked, if they picked one. */
  language?: string | null;
  /**
   * Thread root this draft is a translation of. Carried so a half-written
   * translation picked up later still knows what it belongs to.
   */
  translationOfId?: string | null;
  attachedTexts: Array<{
    clientId: string;
    bodyJson: JSONContent | null;
    bodyHtml: string;
    summary: string;
    /**
     * An edit draft's text attachment that the post already has. Restoring it
     * without these would send it as new text, replacing the stored file.
     */
    mediaId?: string;
    originalBodyJson?: JSONContent | null;
  }>;
  attachmentOrder?: string[];
  mediaAttachments?: LocalDraftMedia[];
  /** Present when the draft is a multi-post thread */
  threadItems?: Array<{
    format: ComposeFormat;
    /** Per-post publish date; empty means "follows the thread". */
    publishedAtInput?: string;
    publishedAtTimeMinutes?: number | null;
    /** Per-post permalink; empty means the server assigns a random id. */
    slug?: string;
    /** The saved draft this post was loaded from, if any. */
    sourcePostId?: string;
    title: string;
    bodyJson: JSONContent | null;
    url: string;
    quoteText: string;
    quoteAuthor: string;
    /** Optional: drafts stored before thread posts kept these lack them. */
    rating?: number;
    showTitle?: boolean;
    showRating?: boolean;
    attachedTexts: Array<{
      clientId: string;
      bodyJson: JSONContent | null;
      bodyHtml: string;
      summary: string;
      mediaId?: string;
      originalBodyJson?: JSONContent | null;
    }>;
    attachmentOrder?: string[];
    mediaAttachments?: LocalDraftMedia[];
  }>;
  savedAt: number;
}

export interface ComposeLabels {
  cancel: string;
  close: string;
  note: string;
  link: string;
  quote: string;
  saveDraft: string;
  saveAsDraft: string;
  discard: string;
  titlePlaceholder: string;
  bodyPlaceholder: string;
  urlPlaceholder: string;
  urlInvalid: string;
  linkUrlRequired: string;
  linkTitleRequired: string;
  linkTitlePlaceholder: string;
  thoughtsPlaceholder: string;
  quotePlaceholder: string;
  authorPlaceholder: string;
  sourcePlaceholder: string;
  attachedText: string;
  attachedTextPlaceholder: string;
  attachedTextHint: string;
  done: string;
  media: string;
  rate: string;
  emoji: string;
  title: string;
  fullscreen: string;
  exitFullscreen: string;
  collection: string;
  searchCollections: string;
  noCollections: string;
  emptyCollections: string;
  post: string;
  addAlt: string;
  addAltTitle: string;
  altPlaceholder: string;
  altHint: string;
  addMore: string;
  removeAttachment: string;
  moveAttachmentEarlier: string;
  moveAttachmentLater: string;
  uploading: string;
  /** Toast shown while the submitted post is being published. */
  publishing: string;
  /** Toast shown while a draft or an edited post is being saved. */
  saving: string;
  /** Toast when exactly one pasted remote image couldn't be rehosted. */
  imageNotRehosted?: string;
  /** Toast when several pasted remote images couldn't be rehosted (uses a {count} placeholder). */
  imagesNotRehosted?: string;
  /** Inline editor label shown when an image node cannot load. */
  brokenImageUnavailable?: string;
  /** Button label for removing a broken inline image. */
  brokenImageDelete?: string;
  /** Button label for replacing a broken inline image. */
  brokenImageReplace?: string;
  /** Button label for opening the original broken image URL. */
  brokenImageOpen?: string;
  loadingPost: string;
  loadPostFailed: string;
  published: string;
  view: string;
  retryAll: string;
  editPost: string;
  update: string;
  confirmCloseTitle: string;
  confirmCloseSubtitle: string;
  confirmCloseSave: string;
  confirmCloseCancel: string;
  confirmCloseDiscard: string;
  confirmAttachedTitle: string;
  confirmAttachedSubtitle: string;
  confirmAttachedSave: string;
  confirmAttachedDiscard: string;
  confirmEditTitle: string;
  confirmEditSubtitle: string;
  confirmEditPublish: string;
  confirmEditDiscard: string;
  confirmFailedFilesTitle: string;
  confirmFailedFilesSubtitle: string;
  confirmFailedFilesEmpty: string;
  confirmFailedFilesPublish: string;
  confirmFailedFilesDraftSubtitle: string;
  confirmFailedFilesDraftEmpty: string;
  confirmFailedFilesSave: string;
  discardChangesConfirm: string;
  drafts: string;
  draftsEmpty: string;
  previewDraft: string;
  draftActions: string;
  deleteDraft: string;
  draftDeleted: string;
  publishFailedDraft: string;
  publishFailed: string;
  publishFailedOffline: string;
  uploadFailedDraft: string;
  /** Toast when a saved post's text went up and some of its files didn't. */
  uploadFailedTextSaved: string;
  /** Toast after saving a draft. */
  draftSaved: string;
  /** Toast after saving changes to a published post. */
  postUpdated: string;
  addCollection: string;
  collectionCountLabel: string;
  draftRestored: string;
  draftStoreFailed: string;
  /** Toast when a restored post is missing files that never finished uploading. */
  draftFilesMissing: string;
  reply: string;
  publishHideFromLatest: string;
  publishPrivate: string;
  publishSettings: string;
  languageLabel: string;
  languageAuto: string;
  languageAutoHint: string;
  languageAutoDetected: string;
  languageAutoPending: string;
  languageTriggerLabel: string;
  translationOf: string;
  translationContext: string;
  translationContextInLanguage: string;
  translationContextOpen: string;
  translationContextOriginal: string;
  translationContextHide: string;
  translationContextHideLong: string;
  translationContextShow: string;
  translationContextShowLong: string;
  publishVisibilityLabel: string;
  publishVisibilityPublic: string;
  publishVisibilityPublicHint: string;
  publishVisibilityHiddenFromLatest: string;
  publishVisibilityHiddenFromLatestHint: string;
  publishVisibilityUnlisted: string;
  publishVisibilityUnlistedHint: string;
  publishVisibilityPrivate: string;
  publishVisibilityPrivateHint: string;
  publishDateLabel: string;
  publishDateHint: string;
  publishDateReset: string;
  publishDateInvalid: string;
  publishDateFutureError: string;
  publishDateSummaryNow: string;
  publishDateSummaryAction: string;
  publishSlugLabel: string;
  publishSlugPlaceholder: string;
  publishSlugHint: string;
  publishSlugAuto: string;
  publishSlugSummaryAuto: string;
  publishSlugSummaryAction: string;
  publishSlugReset: string;
  publishSlugSuggested: string;
  publishSlugGenerating: string;
  publishSlugChecking: string;
  publishSlugTaken: string;
  publishSlugInvalid: string;
  publishSlugReserved: string;
  postHiddenFromLatest: string;
  postUnlisted: string;
  postPrivately: string;
  quietReplyLabel: string;
  quietReplyHint: string;
  threadLimitReached: string;
  showMore: string;
  showLess: string;
  editing: string;
  composeDialogLabel: string;
  slashHint: string;
  highlight: string;
  insertParagraph?: string;
  codeBlock?: CodeBlockNodeLabels;
  detailsCallout?: DetailsCalloutLabels;
  tableControls: TableControlLabels;
  collectionFormLabels: CollectionFormLabels;
}

export interface ComposeFullscreenReplyContext {
  contentHtml: string;
  dateText: string;
  expanded: boolean;
}

export interface ComposeEditorSelection {
  from: number;
  to: number;
}

export interface ComposeFullscreenOpenDetail {
  json: JSONContent | null;
  title: string;
  showTitle: boolean;
  selection?: ComposeEditorSelection | null;
  labels?: ComposeLabels;
  replyContext?: ComposeFullscreenReplyContext | null;
  editorIndex?: number;
}

export interface ComposeFullscreenCloseDetail {
  json: JSONContent | null;
  title: string;
  showTitle: boolean;
  selection?: ComposeEditorSelection | null;
  replyExpanded: boolean;
  intent?: "publish";
  editorIndex?: number;
}

export type ComposeVisibility =
  "public" | "latest_hidden" | "unlisted" | "private";

export type ComposeSubmitAttachment =
  | {
      type: "media";
      clientId: string;
      mediaId: string | null;
      alt?: string;
    }
  | {
      type: "text";
      clientId: string;
      bodyJson: JSONContent;
      summary: string;
      mediaId?: string;
      originalBodyJson?: JSONContent | null;
    };

export interface ComposeSubmitDetail {
  format: ComposeFormat;
  title: string;
  body: string;
  url: string;
  quoteText: string;
  quoteAuthor: string;
  status: "published" | "draft";
  visibility?: ComposeVisibility;
  slug?: string;
  publishedAt?: number;
  rating: number;
  collectionIds: string[];
  attachments: ComposeSubmitAttachment[];
  editPostId?: string;
  /** Identifies an existing server draft loaded through the drafts workflow. */
  draftSourceId?: string;
  /** The ID a new post is saved under. See `LocalDraft.newPostId`. */
  newPostId?: string;
  /** It was sent before, so the server may already have it. */
  newPostSentBefore?: boolean;
  /**
   * The saved post as it was when the composer loaded it. Absent when it was
   * opened from a backup and the server could not be asked.
   */
  serverPost?: { status: "published" | "draft"; attachmentIds: string[] };
  replyToId?: string;
  quietReply?: boolean;
  replyThreadRootId?: string;
  replyRefreshKind?: "timeline-item" | "post-card" | "post-view";
  replyRefreshId?: string;
  /**
   * Content language chosen by the author. Absent means "nobody said" — the
   * server reads one out of the text rather than guessing in the browser,
   * because it sees the final text.
   */
  language?: string;
  /** Thread root this post is being written as a translation of. */
  translationOfId?: string;
  /** Present when submitting a multi-post thread; index 0 is the root */
  threadPosts?: ComposeSubmitDetail[];
}

/** One language the site publishes, as offered in the composer. */
export interface ComposeLanguage {
  /** Canonical BCP 47 tag. */
  tag: string;
  /** The language's own name for itself, e.g. "日本語". */
  label: string;
}

export interface ComposeCollection {
  id: string;
  title: string;
  slug: string;
}
