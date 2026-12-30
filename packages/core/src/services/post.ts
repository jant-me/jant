/**
 * Post Service (v2)
 *
 * CRUD operations for posts with Thread support.
 * Posts have format (note/link/quote), status (draft/published),
 * visibility (public/latest_hidden/private), featuredAt, and pinnedAt timestamp.
 */

import {
  eq,
  and,
  or,
  type SQL,
  type SQLWrapper,
  isNull,
  ne,
  desc,
  inArray,
  notInArray,
  sql,
  isNotNull,
  asc,
  lte,
  gt,
  getTableColumns,
} from "drizzle-orm";
import {
  type Database,
  batchQueryRows,
  supportsDrizzleTransaction,
} from "../db/index.js";
import type { DatabaseDialect } from "../db/dialect.js";
import {
  sqliteSchemaBundle,
  type DatabaseSchema,
} from "../db/schema-bundle.js";
import {
  buildRootActivityExpr,
  rootActivityColumns,
} from "../db/thread-activity.js";
import {
  buildEffectiveVisibilityExpr,
  buildReaderVisibilityConditions,
  type ReaderVisibilityOptions,
} from "../db/post-visibility.js";
import { createEntityId, createTypeIdAfter } from "../lib/ids.js";
import {
  decodePostListCursor,
  encodePostListCursor,
  THREAD_POSTS_SORT_MODE,
  type PostListCursorKeyKind,
  type PostListCursorValue,
} from "../lib/post-list-cursor.js";
import { calendarPeriodsIn, now, type CalendarPeriod } from "../lib/time.js";
import { trimTiptapBody } from "../lib/tiptap-render.js";
import {
  POST_BODY_HTML_VERSION,
  renderPostBodyHtml,
  resolvePostBodyHtml,
  tryPreparePostBodyHtml,
} from "../lib/post-body-html.js";
import { extractSummary, extractBodyText } from "../lib/summary.js";
import { countPostWords } from "../lib/word-count.js";
import {
  THREAD_LEADING_REPLIES,
  THREAD_TRAILING_REPLIES,
} from "../lib/thread-fold.js";
import { markdownToTiptapJson } from "../lib/markdown-to-tiptap.js";
import { generatePostSlug } from "../lib/slug.js";
import { getSlugValidationIssue } from "../lib/slug-format.js";
import { isReservedPath } from "../lib/constants.js";
import { normalizePath } from "../lib/url.js";
import { slugify } from "../lib/slugify.js";
import type { StorageDriver } from "../lib/storage.js";
import type { MediaService } from "./media.js";
import {
  FORMATS,
  isListedForReader,
  MAX_MEDIA_ATTACHMENTS,
  STATUSES,
  VISIBILITIES,
} from "../types.js";
import type {
  ArchiveVisibility,
  CollectionSortOrder,
  Format,
  Status,
  Visibility,
  SortOrder,
  MediaKind,
  Post,
  CreatePost,
  PostAttachmentInput,
  UpdatePost,
  ThreadTimelineContext,
} from "../types.js";
import {
  ConflictError,
  ValidationError,
  NotFoundError,
} from "../lib/errors.js";
import {
  isValidContentLanguage,
  normalizeContentLanguage,
  toLanguagePrefix,
} from "../i18n/locales.js";
import { readLanguageSettings } from "./language.js";
import { getOrBuildEntry } from "../i18n/supported-locales.js";
import { suggestPostLanguage } from "../lib/lang-detect.js";
import { createPathService, type PathService } from "./path.js";
import {
  resolveLinkPreview,
  type LinkPreviewImage,
} from "../lib/link-preview.js";
import { getPreviewStorageKey } from "../lib/upload.js";
import { generateRandomId } from "../lib/nanoid.js";
import { resolveSummaryConfig } from "../lib/resolve-config.js";
import type { Bindings } from "../types/bindings.js";
import type { SettingsService } from "./settings.js";

/** Dependencies for operations that coordinate with other services */
export interface PostDeleteDeps {
  media: MediaService;
  storage?: StorageDriver | null;
}

export interface RebuildBodyHtmlOptions {
  /** Batch size (1..100, default 50). */
  limit?: number;
  /** Exclusive post ID cursor. */
  cursor?: string;
  /** Compute and report changes without writing them. */
  dryRun?: boolean;
  /** Summary settings used only when a canonical legacy body is upgraded. */
  summaryConfig?: SummaryConfig;
}

export interface RebuildBodyHtmlResult {
  processed: number;
  wouldRebuild: number;
  rebuilt: number;
  wouldUpgradeFootnotes: number;
  upgradedFootnotes: number;
  skipped: number;
  conflicted: number;
  failed: number;
  failures: Array<{ postId: string; error: string }>;
  nextCursor: string | null;
  done: boolean;
  targetVersion: number;
}

export interface PostAttachmentDeps extends PostDeleteDeps {
  storageDriver: string;
  maxFileSizeMB: number;
}

export interface PostTimeRange {
  after: number;
  before: number;
  axis: "published" | "sort";
}

export interface PostFilters {
  format?: Format;
  /** Multiple formats OR'd together (`format IN (...)`). */
  formats?: Format[];
  status?: Status;
  visibility?: Visibility;
  /** Multiple archive visibilities OR'd together (`featured` flag + stored visibilities). */
  archiveVisibilities?: ArchiveVisibility[];
  pinned?: boolean;
  featured?: boolean;
  collectionId?: string;
  collectionIds?: string[];
  /** Exclude posts that are replies (have replyToId set) */
  excludeReplies?: boolean;
  /** Exclude posts hidden from Latest from results */
  excludeLatestHidden?: boolean;
  /** Keep only what a signed-out reader may list: no Unlisted, no Private. */
  listedForReader?: boolean;
  threadId?: string;
  /**
   * Restrict to these Posts. The list becomes one `IN (…)`, so a caller keeps
   * it within a single statement's parameter budget — 50 is what D1 leaves
   * room for beside the other conditions.
   */
  ids?: string[];
  /** Unix timestamp (inclusive) — only posts published at or after this time */
  publishedAfter?: number;
  /** Unix timestamp (exclusive) — only posts published before this time */
  publishedBefore?: number;
  /**
   * Unix timestamp (inclusive) — range filter on whichever column `sortBy`
   * selects. Kept separate from `publishedAfter` so a caller can pin a
   * publication window (the RSS delay) and still filter on the sort axis.
   */
  axisAfter?: number;
  /** Unix timestamp (exclusive) — upper bound on the `sortBy` column */
  axisBefore?: number;
  /** Disjoint `[after, before)` windows OR'd together (for non-contiguous multi-year filters). */
  timeRanges?: PostTimeRange[];
  /** Media kinds to filter by (OR logic: post has media of ANY selected kind). */
  mediaKinds?: MediaKind[];
  /**
   * Restrict to one BCP 47 content language (canonical form, matched exactly).
   *
   * A plain column predicate is correct at every grain because `post.language`
   * is uniform across a Thread — replies inherit the Root's value and a
   * language change rewrites the whole Thread. It rides along as a residual
   * predicate on the existing hot-path partial indexes rather than getting its
   * own index; see the multilingual design notes for the upgrade path.
   */
  lang?: string;
  /** Filter by media presence */
  hasMedia?: boolean;
  /** Filter by title presence */
  hasTitle?: boolean;
  /** Filter by rating presence */
  hasRating?: boolean;
  /**
   * Filter thread roots by whether their thread contains published replies.
   * Only meaningful together with `excludeReplies` (replies never match).
   */
  hasReplies?: boolean;
  /**
   * Disjunctive branches (`match=any`): a post matches when AT LEAST ONE branch
   * matches, in addition to the outer structural floor (`status`,
   * `listedForReader`, `excludeReplies`, `lang`, etc.).
   */
  anyOf?: PostFilters[];
  /** Explicit result sort order */
  sortOrder?: SortOrder;
  /**
   * Time axis for chronological queries (defaults to announced activity).
   *
   * - `activity` — `lastActivityAt`: last announced post. Quiet replies do not
   *   move it. Latest and the feeds use this.
   * - `thread_updated` — `threadUpdatedAt`: last post of any kind, quiet
   *   included. The archive's updated sort uses this.
   * - `published` — when the Thread root itself was published.
   *
   * Selects the column used for sorting **and** for the year/month bucketing
   * done by `countByYearMonth` and `getDistinctYears`, so a caller that groups
   * its results cannot end up with buckets that disagree with the order.
   */
  sortBy?: "activity" | "thread_updated" | "published";
  /** Ignore global pinned ordering when results must remain chronological. */
  ignorePinnedSort?: boolean;
  limit?: number;
  offset?: number; // offset for page-based pagination
}

/** Where `PostService.listPage` starts, and how much it returns. */
export interface PostListPageOptions {
  /** `nextCursor` from the previous page; omit for the first. */
  cursor?: string;
  /** Posts per page. */
  limit: number;
}

/**
 * One page of Posts, and the cursor that continues it. See
 * `PostService.listPage` and `PostService.listCollectionThreadRootPage`.
 */
export interface PostListPage {
  posts: Post[];
  /** Opaque. `null` when no further page exists. */
  nextCursor: string | null;
}

/** What one filter measured over a set of Posts. See `aggregateMany`. */
export interface PostFilterAggregate {
  count: number;
  /** Newest activity among the matched rows; `null` when nothing matched. */
  recentActivityAt: number | null;
}

/** Config for automatic summary extraction */
export interface SummaryConfig {
  maxParagraphs: number;
  maxChars: number;
}

export interface ThreadRootPageOptions {
  status?: Status;
  listedForReader?: boolean;
  excludeLatestHidden?: boolean;
  /** See `PostFilters.lang`. */
  lang?: string;
  /** Exclude Posts published at or after this Unix timestamp. */
  publishedBefore?: number;
  /** Restrict to these Threads, by root ID. Same budget as `PostFilters.ids`. */
  threadIds?: string[];
  /** Restrict by the Thread root's format without excluding Child Posts. */
  rootFormat?: Format;
  /** Restrict to Threads with at least one rated published post. */
  hasRating?: true;
  /**
   * Restrict to Threads whose root matches these filters, the way a list of
   * roots would (`excludeReplies` is implied). Lets a Thread-grouped order,
   * such as a collection's, take the same filter dimensions `list()` does.
   * Sorting and paging fields are ignored.
   */
  rootFilters?: PostFilters;
  limit?: number;
  offset?: number;
}

interface CollectionFeedEntryOptions extends ThreadRootPageOptions {
  /** Ignore per-collection pinned ordering when sorting collection feeds. */
  ignoreCollectionPinnedSort?: boolean;
}

interface CollectionThreadRootPageOptions extends ThreadRootPageOptions {
  sortOrder?: CollectionSortOrder;
}

interface CursorSortKey {
  direction: "asc" | "desc";
  expr: SQLWrapper;
  value: number | string;
}

/**
 * How `list()` orders Posts: `sortOrder` on the `sortBy` axis, pinned Posts
 * first unless `pinned` is off.
 */
interface ListSort {
  order: SortOrder;
  axis: NonNullable<PostFilters["sortBy"]>;
  pinned: boolean;
}

/** One term of a paged ORDER BY: `list()`'s, a collection's, or a Thread's. */
interface ListSortKey {
  /** Selectable as a column, so a page's cursor is read from SQL. */
  expr: SQL;
  direction: "asc" | "desc";
  kind: PostListCursorKeyKind;
}

export interface CollectionFeedEntry {
  post: Post;
  collectedAt: number;
}

export interface FeaturedThreadTimelinePost {
  post: Post;
  /** Zero-based position among the Thread's published Posts; the root is 0. */
  position: number;
}

/**
 * Where one gap in a curated Featured Thread points: the first Post of the run
 * it hides, as `lib/thread-fold.ts` has every gap do. Only its address is
 * loaded, since nothing renders it.
 */
export interface FeaturedThreadGapTarget {
  id: string;
  /** Canonical slug from `path_registry`. */
  slug: string;
  /** The shown Post the hidden run starts right after. */
  afterPostId: string;
}

/**
 * Bounded projection for one curated Featured Thread.
 *
 * `posts` contains only the Root, every Featured Post, and the final published
 * Post, in Thread order. Positions preserve the hidden-gap counts without
 * loading the omitted Posts or their related metadata.
 */
export interface FeaturedThreadTimelineData {
  posts: FeaturedThreadTimelinePost[];
  featuredPostIds: string[];
  /** The first hidden Post of each run between two shown ones. */
  gapTargets: FeaturedThreadGapTarget[];
}

/** Minimal projection used by the sitemap renderer. */
export interface SitemapPostEntry {
  id: string;
  /** Canonical slug from `path_registry` */
  slug: string;
  /** Primary alias, if the post has one; used in preference to `slug` for URLs */
  alias: string | null;
  updatedAt: number;
  featuredAt: number | null;
  /** Content language, when the post has one. */
  language: string | null;
  /** Translation group, used to emit sitemap `hreflang` alternates. */
  translationGroupId: string | null;
}

/**
 * What an address the author pasted turned out to be, for the one question the
 * translation picker asks: can this Thread be linked to that one?
 *
 * Every "no" carries which one it is, because the author is looking at a page
 * they know exists and needs to be told what is wrong with it, not that the
 * search found nothing.
 */
export type TranslationCandidateResolution =
  /** Linkable: the Thread root the address names. */
  | { status: "ok"; post: Post }
  /** No page at that address — a typo, or something since deleted. */
  | { status: "not_found" }
  /** A real page, but a collection or an archive rather than a Post. */
  | { status: "not_a_post" }
  /** The Thread the author is already linking from. */
  | { status: "same_thread" }
  | { status: "unpublished" }
  /** Nothing to translate between until it has a language. */
  | { status: "no_language" }
  /** Written in the same language as this Thread. */
  | { status: "same_language" }
  /** A Thread already linked here speaks for that language. */
  | { status: "language_taken"; language: string }
  /** Both sides carry a group; linking would silently merge them. */
  | { status: "group_conflict" }
  /** Its group already holds this Thread's language. */
  | { status: "group_language_taken"; language: string };

/** A Post together with the custom URL that has taken over as its address. */
export interface PostWithCanonicalAlias {
  post: Post;
  /**
   * The newest registered `alias`, which is the address a slug URL redirects
   * to. Null when the Post still answers at its slug.
   */
  canonicalAlias: string | null;
}

export interface PostService {
  getById(id: string): Promise<Post | null>;
  getByIds(ids: string[]): Promise<Post[]>;
  /**
   * The Post a resolved path points at, plus its canonical address, in one
   * read.
   *
   * Serving a Post URL needs three things the registry and the Post row hold
   * between them: the row, the Post's slug, and whether a custom URL has taken
   * over as its address. Asking for those separately put three round trips at
   * the head of every Post page, so they come back together.
   *
   * @param postId - TypeID of the Post
   * @returns The hydrated Post and its canonical alias, or null when no such
   *   Post exists or it has no slug
   * @example
   * ```ts
   * const loaded = await posts.getWithCanonicalAlias(resolved.postId);
   * if (loaded?.canonicalAlias) redirect(loaded.canonicalAlias);
   * ```
   */
  getWithCanonicalAlias(postId: string): Promise<PostWithCanonicalAlias | null>;
  getBySlug(slug: string): Promise<Post | null>;
  suggestSlug(input: {
    title?: string;
    slug?: string;
    excludePostId?: string;
  }): Promise<string>;
  checkSlugAvailability(slug: string, excludePostId?: string): Promise<boolean>;
  /**
   * Posts matching `filters`, in the order `sortOrder`, `sortBy`, `featured`,
   * and `ignorePinnedSort` select. Pages by `limit` and `offset`; a caller
   * handing pages to a client that walks them uses {@link listPage} instead.
   */
  list(filters?: PostFilters): Promise<Post[]>;
  /**
   * One page of {@link list}, and an opaque cursor for the next.
   *
   * The cursor carries the sort mode and the sort-key values of the page's
   * last row, so the next page resumes from that position without looking the
   * row up again. A Post that exists for the whole walk and keeps its place in
   * the order is returned exactly once, whatever else is created, deleted, or
   * edited in between. A Post whose sort key changes mid-walk can be skipped
   * or repeated.
   *
   * @param filters - What to list and in which order, as for {@link list}
   * @param page - The previous page's `nextCursor`, and the page size
   * @returns The page's Posts and the cursor after them, `null` on the last page
   * @throws {ValidationError} When the cursor can't be read or was taken in
   *   another sort mode
   * @example
   * ```ts
   * const first = await posts.listPage({ status: "published" }, { limit: 20 });
   * const second = await posts.listPage(
   *   { status: "published" },
   *   { cursor: first.nextCursor ?? undefined, limit: 20 },
   * );
   * ```
   */
  listPage(
    filters: Omit<PostFilters, "limit" | "offset">,
    page: PostListPageOptions,
  ): Promise<PostListPage>;
  /**
   * List minimal fields needed to render sitemap entries, paginated by `id`
   * (ascending). Excludes replies, private posts, deleted posts, and drafts.
   *
   * Uses keyset pagination on the primary key so old sitemap shards are cheap
   * to serve and stable across shard boundaries: a newly created post always
   * gets a larger TypeID than any previously-committed post, so it lands in
   * the last shard and never rewrites older ones.
   *
   * @param options.afterId  Exclusive lower bound on `id`. Omit for the first
   *                         shard.
   * @param options.limit    Maximum rows to return.
   */
  listForSitemap(options: {
    afterId?: string;
    limit: number;
  }): Promise<SitemapPostEntry[]>;
  /** Count posts that qualify for the sitemap (same filters as `listForSitemap`) */
  countForSitemap(): Promise<number>;
  /**
   * Return the id at the given 0-based offset in the sitemap ordering.
   * Used to compute keyset cursors for sharded sitemap endpoints.
   *
   * Returns `null` when the offset is beyond the available rows.
   *
   * Walks the primary-key index with `ORDER BY id ASC LIMIT 1 OFFSET ?` —
   * SQLite/D1 scan only the index for this, not the row data.
   */
  getSitemapIdAt(offset: number): Promise<string | null>;
  /** Count posts matching filters (ignores offset, limit) */
  count(filters?: PostFilters): Promise<number>;
  /** Count posts matching filters up to a fixed limit (ignores offset, limit) */
  countUpTo(filters: PostFilters | undefined, limit: number): Promise<number>;
  /**
   * Measure several filters at once, in a single round trip.
   *
   * One table scan with one `SUM(CASE …)` and one `MAX(CASE …)` per filter,
   * rather than one query per filter. On Workers the round trip is the cost
   * that matters, and a page that lists twenty smart collections would
   * otherwise pay twenty of them — `Promise.all` only turns "slow in sequence"
   * into "expensive in parallel".
   *
   * Every predicate is built by the same `buildFilterConditions` a single
   * `count` uses, so the numbers here and the numbers on the pages they link to
   * cannot drift.
   *
   * `recentActivityAt` is the newest activity among the matched rows, on the
   * one definition {@link buildRootActivityExpr} holds for everything that
   * orders or dates a Thread. It reads the matched row's own columns, so it
   * describes a Thread only when `base` excludes replies — which is what every
   * caller does, because a reply is not a member of anything.
   *
   * @param filters - One filter per measurement, in order
   * @param base - Applied to every measurement: the site, the reader's
   *   visibility floor, and anything else common to all of them
   * @returns Count and newest activity, positionally matching `filters`;
   *   `recentActivityAt` is `null` where nothing matched
   * @example
   * await posts.aggregateMany([{ format: "note" }, { format: "quote" }], base);
   * // [{ count: 12, recentActivityAt: 1706100000 }, { count: 5, … }]
   */
  aggregateMany(
    filters: readonly PostFilters[],
    base: PostFilters,
  ): Promise<PostFilterAggregate[]>;
  /**
   * Count posts grouped by year-month (YYYY-MM) on the `sortBy` time axis, as
   * the site's wall clock in `timeZone` reads it.
   */
  countByYearMonth(
    filters: PostFilters,
    timeZone: string,
  ): Promise<{ yearMonth: string; count: number }[]>;
  create(data: CreatePost, summaryConfig?: SummaryConfig): Promise<Post>;
  createWithAttachments(
    data: CreatePost,
    attachments: PostAttachmentInput[] | undefined,
    deps: PostAttachmentDeps,
    summaryConfig?: SummaryConfig,
  ): Promise<Post>;
  /**
   * Atomically create a thread of posts. The first item is the root; each
   * subsequent item is automatically chained as a reply to the previous one.
   * When the first item quietly extends an existing thread, the quiet behavior
   * applies to every new reply in the batch.
   * On failure, all already-created posts are rolled back.
   *
   * @param items - Ordered list of (data, attachments) pairs; at least 2 required
   * @param deps - Media/storage dependencies
   * @param summaryConfig - Optional summary extraction config
   * @returns Ordered list of created posts; posts[0] is the root
   */
  createThreadWithAttachments(
    items: Array<{
      data: CreatePost;
      attachments: PostAttachmentInput[] | undefined;
    }>,
    deps: PostAttachmentDeps,
    summaryConfig?: SummaryConfig,
  ): Promise<Post[]>;
  update(
    id: string,
    data: UpdatePost,
    summaryConfig?: SummaryConfig,
  ): Promise<Post | null>;
  updateWithAttachments(
    id: string,
    data: UpdatePost,
    attachments: PostAttachmentInput[] | undefined,
    deps: PostAttachmentDeps,
    summaryConfig?: SummaryConfig,
  ): Promise<Post | null>;
  /**
   * Soft-delete a post and clean up its media (storage files + DB records).
   * Thread roots cascade to all replies.
   *
   * @param id - Post ID
   * @param deps - Media service and optional storage driver for file cleanup
   */
  delete(id: string, deps?: PostDeleteDeps): Promise<boolean>;
  /**
   * Replace a saved Thread draft with a new version of it.
   *
   * A draft that continues a published Thread is replaced together with the
   * drafts chained after it. A published Thread is refused.
   *
   * The old version is deleted first, which releases its paths and its ID for
   * the new one. Its attachments are detached before that, since the new version
   * sends back the ones it keeps by ID; once the new Thread is created, the
   * ones it left out are deleted.
   *
   * @param id - The old Thread's root, or the one post to replace
   * @param items - The new version, as `createThreadWithAttachments` takes it
   * @param deps - Media/storage dependencies
   * @param summaryConfig - Optional summary extraction config
   * @returns Ordered list of created posts; posts[0] is the root
   */
  replaceThreadDraft(
    id: string,
    items: Array<{
      data: CreatePost;
      attachments: PostAttachmentInput[] | undefined;
    }>,
    deps: PostAttachmentDeps,
    summaryConfig?: SummaryConfig,
  ): Promise<Post[]>;
  /**
   * Every Post in a Thread, drafts included, in Thread order: the root first,
   * then replies by creation time, then ID.
   */
  getThread(rootId: string): Promise<Post[]>;
  /**
   * One page of a Thread's Posts in Thread order, and an opaque cursor for the
   * next.
   *
   * Pages like {@link listPage}. A new reply joins the end of the Thread, so a
   * walk that is still going when one is published reaches it rather than
   * skipping it. A fold's gap carries a cursor from
   * `encodeThreadPostsCursorAfter`, which opens the run the fold hides.
   *
   * @param threadId - The Thread root's ID
   * @param options - Which Posts to include; `status` defaults to `published`
   * @param page - The previous page's `nextCursor`, and the page size
   * @returns The page's Posts and the cursor after them, `null` on the last page
   * @throws {ValidationError} When the cursor can't be read or was taken in
   *   another order
   * @example
   * ```ts
   * const first = await posts.listThreadPostsPage(root.id, {}, { limit: 100 });
   * ```
   */
  listThreadPostsPage(
    threadId: string,
    options: { status?: Status },
    page: PostListPageOptions,
  ): Promise<PostListPage>;
  /**
   * How many published Posts each Thread holds, its root included.
   *
   * @param threadIds - Thread root IDs; duplicates are fine
   * @returns Map of Thread root ID to its published Post count; a Thread with
   *   nothing published is absent
   * @example
   * const counts = await posts.countThreadPosts([root.id]);
   * counts.get(root.id); // 12
   */
  countThreadPosts(threadIds: string[]): Promise<Map<string, number>>;
  /**
   * 1-based position of a Post in the reply chain running from its Thread root
   * down to it: a root is 1, a reply to it is 2, a reply to that is 3.
   *
   * Threads are stored as a tree (`replyToId`) flattened under one `threadId`,
   * so this is the Post's depth, not how many Posts the Thread holds — two
   * replies to the same parent are both at the same position.
   *
   * @param postId - TypeID of the Post to locate
   * @returns The 1-based position, or 0 when no such Post exists
   * @example
   * // Root -> reply -> reply, asked about the last one
   * await posts.getThreadPosition(lastId); // => 3
   */
  getThreadPosition(postId: string): Promise<number>;
  updateThreadStatusAndVisibility(
    rootId: string,
    status: Status,
    visibility: Visibility,
  ): Promise<void>;
  /**
   * Set the content language of a whole Thread (root and every reply).
   *
   * Thread-wide by design: `post.language` is uniform inside a Thread, which is
   * what lets every language filter stay a plain column predicate. Rejects a
   * language another Post in the same translation group already holds.
   *
   * @param postId - Any Post in the Thread; the Thread is resolved from it
   * @param language - Canonical BCP 47 tag
   * @throws {NotFoundError} When no such Post exists on this site
   * @throws {ConflictError} When the translation group already has that language
   * @example
   * await posts.setThreadLanguage(post.id, "zh-Hans");
   */
  setThreadLanguage(postId: string, language: string): Promise<void>;
  /**
   * Stamp every Post that has no language yet with `language`.
   *
   * Runs once when an author turns multilingual content on, and is idempotent
   * so re-enabling later only touches Posts written while it was off. Scoped to
   * this site — hosted deployments share one database.
   *
   * @param language - Canonical BCP 47 tag of the site's primary language
   * @returns Number of Posts stamped
   * @example
   * await posts.materializeMissingLanguage("zh-Hans"); // => 347
   */
  materializeMissingLanguage(language: string): Promise<number>;
  /** Count Posts on this site that still have no language. */
  countMissingLanguage(): Promise<number>;
  /** Count Posts on this site written in `language`, drafts included. */
  countByLanguage(language: string): Promise<number>;
  /**
   * Every language stamped on this site's Posts, with how many carry it.
   * Drafts included; the pre-multilingual NULL rows are not.
   */
  listLanguagesInUse(): Promise<Array<{ language: string; count: number }>>;
  /**
   * List the Thread roots that are translations of the given Post, excluding
   * the Post itself. Empty when it belongs to no translation group.
   *
   * @param postId - The Post whose translations to list
   * @param reader - What the audience may see. Omit it for the author's view,
   *   which includes drafts and private translations.
   */
  listTranslations(
    postId: string,
    reader?: ReaderVisibilityOptions,
  ): Promise<Post[]>;
  /**
   * List translations for many Thread roots in one round trip, keyed by the
   * root ID that was asked about. Roots with no group, or none the audience
   * may see, are omitted.
   *
   * @param postIds - Thread roots to look up
   * @param reader - What the audience may see. Omit it for the author's view.
   */
  getTranslationsMap(
    postIds: string[],
    reader?: ReaderVisibilityOptions,
  ): Promise<Map<string, Post[]>>;
  /**
   * Find published Thread roots this Post could be linked to as a translation.
   *
   * Filtered server-side rather than in the menu, because "can these two be
   * linked" is a rule the service owns: a candidate has to be a Thread root in
   * a language this Post's translation group does not already hold, and the two
   * groups must not both exist — `linkTranslation` refuses to merge them.
   * Offering a post that will be rejected teaches the author nothing.
   *
   * The match is a plain substring scan over title and body text. It is a
   * deliberate, authenticated action over one author's own posts, so the cost
   * is bounded and the shared search index (which cannot express these filters)
   * is not worth involving.
   *
   * @param postId - Any Post in the Thread looking for a translation
   * @param options - Search text and how many candidates to return
   * @returns Matching Thread roots, newest first
   * @example
   * await posts.listTranslationCandidates(id, { query: "recipe" });
   */
  listTranslationCandidates(
    postId: string,
    options: { query: string; limit?: number },
  ): Promise<Post[]>;
  /**
   * Resolve an address the author pasted into the Thread it names, and say
   * whether this Post could be linked to it as a translation.
   *
   * The same rules as {@link PostService.listTranslationCandidates}, asked
   * about one known Thread instead of searched for — so the answer can be a
   * reason rather than an empty list. An address that lands on a reply names
   * its Thread, because translations link whole Threads.
   *
   * @param postId - Any Post in the Thread looking for a translation
   * @param path - Internal path, as produced by `toInternalPath()`
   * @returns The Thread root to link, or why it cannot be
   * @example
   * await posts.resolveTranslationCandidate(id, "/hello-world");
   * // { status: "unpublished" }
   */
  resolveTranslationCandidate(
    postId: string,
    path: string,
  ): Promise<TranslationCandidateResolution>;
  /**
   * Link two already-published Thread roots as translations of each other.
   *
   * Joins the side without a group into the other's group, minting one when
   * neither has any. Merging two existing groups is refused — that would
   * silently restructure both sides.
   *
   * @throws {ConflictError} When the languages clash or both sides have groups
   */
  linkTranslation(postId: string, otherPostId: string): Promise<void>;
  /**
   * Remove a Thread root from its translation group. When that leaves a single
   * Post behind, its group is cleared too so no one-member groups survive.
   */
  unlinkTranslation(postId: string): Promise<void>;
  /** Get reply counts for multiple posts */
  getReplyCounts(postIds: string[]): Promise<Map<string, number>>;
  /** Get preview replies for multiple thread roots */
  getThreadPreviews(
    rootIds: string[],
    previewCount?: number,
  ): Promise<Map<string, Post[]>>;
  /** Get latest-reply context for multiple thread roots (for timeline display) */
  getThreadTimelineContext(
    rootIds: string[],
  ): Promise<Map<string, ThreadTimelineContext>>;
  /** Count distinct thread roots that contain featured published posts */
  countFeaturedThreadRoots(options?: ThreadRootPageOptions): Promise<number>;
  /** List Featured Thread roots by the latest selected Post publication time. */
  listFeaturedThreadRootIds(options?: ThreadRootPageOptions): Promise<string[]>;
  /** Load only the Posts rendered by the curated Featured Thread timeline. */
  getFeaturedThreadTimelineData(
    rootIds: string[],
  ): Promise<Map<string, FeaturedThreadTimelineData>>;
  /** Count distinct thread roots that contain published posts in the given collection */
  countCollectionThreadRoots(
    collectionId: string,
    options?: ThreadRootPageOptions,
  ): Promise<number>;
  /** Count distinct thread roots that contain published posts in any of the given collections */
  countCollectionThreadRootsForCollections(
    collectionIds: string[],
    options?: ThreadRootPageOptions,
  ): Promise<number>;
  /** Count distinct matching collection Threads up to a fixed limit. */
  countCollectionThreadRootsUpToForCollections(
    collectionIds: string[],
    options: ThreadRootPageOptions | undefined,
    limit: number,
  ): Promise<number>;
  /** List collection thread root IDs ordered by collected-at or rating semantics */
  listCollectionThreadRootIds(
    collectionId: string,
    options?: CollectionThreadRootPageOptions,
  ): Promise<string[]>;
  /** List collection thread root IDs for a union of collections */
  listCollectionThreadRootIdsForCollections(
    collectionIds: string[],
    options?: CollectionThreadRootPageOptions,
  ): Promise<string[]>;
  /**
   * One page of a collection's Thread roots, in the order
   * {@link listCollectionThreadRootIdsForCollections} returns them, and an
   * opaque cursor for the next.
   *
   * Pages the way {@link listPage} does: the cursor records the sort order and
   * the sort-key values of the page's last Thread, so a Thread that is
   * deleted, unpublished, or taken out of the collection between requests
   * doesn't end the walk. A Thread that stays listed and keeps its place is
   * returned exactly once; one whose activity, rating, or pin changes mid-walk
   * can be skipped or repeated.
   *
   * @param collectionIds - The collection, or the union of collections, to list
   * @param options - Which Threads to list and in which order
   * @param page - The previous page's `nextCursor`, and the page size
   * @returns The page's Thread roots and the cursor after them, `null` on the
   *   last page
   * @throws {ValidationError} When the cursor can't be read or was taken in
   *   another order
   * @example
   * ```ts
   * const first = await posts.listCollectionThreadRootPage(
   *   [collection.id],
   *   { status: "published", listedForReader: true, sortOrder: "newest" },
   *   { limit: 20 },
   * );
   * ```
   */
  listCollectionThreadRootPage(
    collectionIds: string[],
    options: Omit<CollectionThreadRootPageOptions, "limit" | "offset">,
    page: PostListPageOptions,
  ): Promise<PostListPage>;
  /** List collection feed entries ordered by latest added-at timestamp */
  listCollectionFeedEntries(
    collectionId: string,
    options?: CollectionFeedEntryOptions,
  ): Promise<CollectionFeedEntry[]>;
  /** List collection feed entries for a union of collections */
  listCollectionFeedEntriesForCollections(
    collectionIds: string[],
    options?: CollectionFeedEntryOptions,
  ): Promise<CollectionFeedEntry[]>;
  /**
   * Fetch published Posts for each requested Thread root, in Thread order: the
   * root first, then replies by creation time, then ID.
   */
  getPublishedThreads(
    rootIds: string[],
    options?: Pick<PostFilters, "publishedBefore">,
  ): Promise<Map<string, Post[]>>;
  /**
   * Get distinct years with posts, bucketed on the `sortBy` time axis as the
   * site's wall clock in `timeZone` reads it.
   */
  getDistinctYears(filters: PostFilters, timeZone: string): Promise<number[]>;
  /**
   * For each Thread ID, resolve the Post that currently ends the chain: the
   * last in Thread order, so the root only while it has no replies.
   *
   * Two callers need two different answers. Readers ask what the audience can
   * see, so drafts must not count — the Reply affordance belongs on the last
   * published Post. The reply guard asks what the chain physically ends with,
   * and there an unpublished draft still owns the slot: attaching a second
   * reply to the same parent would fork a structure that is meant to be linear.
   *
   * @param threadIds - Thread root IDs to resolve (duplicates are fine)
   * @param options - `includeDrafts` counts unpublished members as the tail
   * @returns Map of Thread root ID to its tail Post ID; threads with no
   *   matching member are absent from the map
   * @example
   * ```ts
   * const tails = await posts.getThreadTailIds([root.id], { includeDrafts: true });
   * const tailId = tails.get(root.id);
   * ```
   */
  getThreadTailIds(
    threadIds: string[],
    options?: { includeDrafts?: boolean },
  ): Promise<Map<string, string>>;
  /**
   * Rebuild `post.body_text` for a batch of non-deleted posts, cursor-paginated
   * by post id. For each row, recomputes the plain-text extraction via
   * `extractBodyText(body)` and writes it back only when it differs from the
   * stored value. FTS indexes (SQLite trigger / Postgres generated column)
   * refresh automatically on the UPDATE.
   *
   * Idempotent: re-running after a no-op pass returns `updated: 0`.
   *
   * @param options.limit  Batch size (1..500, default 50)
   * @param options.cursor Exclusive lower bound on post id; pass the previous
   *                       response's `nextCursor` to continue
   * @returns processed/updated/skipped counts, the next cursor, and a `done`
   *          flag the caller uses to terminate the loop
   */
  reindexBodyText(options?: { limit?: number; cursor?: string }): Promise<{
    processed: number;
    updated: number;
    skipped: number;
    nextCursor: string | null;
    done: boolean;
  }>;
  /**
   * Upgrade recognized legacy footnotes and rebuild stored post body HTML for
   * this site.
   *
   * Updates use compare-and-swap guards so concurrent edits win. Editorial
   * timestamps are never touched. The operation is cursor-paginated,
   * idempotent, and supports a read-only dry run.
   */
  rebuildBodyHtml(
    options?: RebuildBodyHtmlOptions,
  ): Promise<RebuildBodyHtmlResult>;
}

/**
 * Rebuild body HTML using the site's current runtime summary settings.
 *
 * Internal maintenance routes do not run behind the normal app-config
 * middleware, so this service-level orchestration preserves the same
 * DB → environment → built-in resolution used by regular requests.
 *
 * @param services - Site-scoped post and settings services.
 * @param env - Runtime environment bindings.
 * @param options - Rebuild options supplied by the maintenance caller.
 * @returns Rebuild progress and outcome counts.
 */
export async function rebuildPostBodyHtmlWithRuntimeSettings(
  services: Pick<
    { posts: PostService; settings: SettingsService },
    "posts" | "settings"
  >,
  env: Bindings,
  options: Omit<RebuildBodyHtmlOptions, "summaryConfig"> = {},
): Promise<RebuildBodyHtmlResult> {
  const allSettings = await services.settings.getAll();
  return services.posts.rebuildBodyHtml({
    ...options,
    summaryConfig: resolveSummaryConfig(env, allSettings),
  });
}

const SLUG_RE = /^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/;

const INVALID_POST_BODY_MESSAGE =
  "The body isn't a TipTap JSON document. Send a doc node as a JSON string, or send Markdown as bodyMarkdown.";

function isValidSlug(value: string): boolean {
  return SLUG_RE.test(value);
}

// Re-export shared constraint detection — see db/dialect.ts
import { isUniqueConstraintError } from "../db/dialect.js";

function hasNonEmptyText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function ensureAllowedPostValue<T extends string>(
  value: string,
  allowed: readonly T[],
  message: string,
  ErrorCtor: new (message: string) => Error = ValidationError,
): T {
  if ((allowed as readonly string[]).includes(value)) {
    return value as T;
  }

  throw new ErrorCtor(message);
}

function ensurePostFormat(
  value: string,
  ErrorCtor: new (message: string) => Error = ValidationError,
): Format {
  return ensureAllowedPostValue(
    value,
    FORMATS,
    "Format must be note, link, or quote.",
    ErrorCtor,
  );
}

function ensurePostStatus(
  value: string,
  ErrorCtor: new (message: string) => Error = ValidationError,
): Status {
  return ensureAllowedPostValue(
    value,
    STATUSES,
    "Status must be draft or published.",
    ErrorCtor,
  );
}

function ensurePostVisibility(
  value: string,
  ErrorCtor: new (message: string) => Error = ValidationError,
): Visibility {
  return ensureAllowedPostValue(
    value,
    VISIBILITIES,
    "Visibility must be public, hidden from Latest, unlisted, or private.",
    ErrorCtor,
  );
}

function ensurePostRating(
  value: number | null | undefined,
  ErrorCtor: new (message: string) => Error = ValidationError,
): number | null {
  if (value === null || value === undefined) {
    return null;
  }

  if (
    Number.isFinite(value) &&
    value >= 0.5 &&
    value <= 5 &&
    Number.isInteger(value * 2)
  ) {
    return value;
  }

  throw new ErrorCtor("Rating must be between 0.5 and 5 in 0.5 increments.");
}

/**
 * Normalize a caller-supplied content language to what the column stores.
 *
 * Empty, missing, and unparseable values all become `null` — the single-language
 * state — so the column never holds a half-set value. Whether the tag is one
 * the site actually offers is a settings-layer question, checked where the site
 * language configuration is in scope.
 *
 * @param value - Raw BCP 47 tag from a request or import
 * @returns Canonical tag (`zh-Hans`), or `null` when there is nothing to store
 * @example
 * normalizePostLanguage("ZH-hans"); // "zh-Hans"
 * normalizePostLanguage("  ");      // null
 */
export function normalizePostLanguage(
  value: string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (!isValidContentLanguage(trimmed)) {
    throw new ValidationError(
      "Enter a valid BCP 47 language tag (e.g. en, zh-Hans, ja).",
    );
  }
  return normalizeContentLanguage(trimmed);
}

function assertPostFormatShape(data: {
  format: Format;
  title?: string | null;
  body?: unknown;
  url?: string | null;
  quoteText?: string | null;
  hasAttachments?: boolean;
}): void {
  const hasTitle = hasNonEmptyText(data.title);
  const hasUrl = hasNonEmptyText(data.url);
  const hasQuoteText = hasNonEmptyText(data.quoteText);

  if (data.format === "note") {
    if (hasUrl) {
      throw new ValidationError("Notes can't include a URL.");
    }
    if (hasQuoteText) {
      throw new ValidationError("Notes can't include quoted text.");
    }
    // hasAttachments === undefined means unknown (e.g. update without
    // attachment changes) — skip the empty-content check in that case.
    if (
      !hasTitle &&
      !data.body &&
      data.hasAttachments !== undefined &&
      !data.hasAttachments
    ) {
      throw new ValidationError(
        "Notes need a title, body, or at least one attachment.",
      );
    }
    return;
  }

  if (data.format === "link") {
    if (!hasTitle) {
      throw new ValidationError("Link posts need a title.");
    }
    if (!hasUrl) {
      throw new ValidationError("Link posts need a URL.");
    }
    if (hasQuoteText) {
      throw new ValidationError("Link posts can't include quoted text.");
    }
    return;
  }

  if (!hasQuoteText) {
    throw new ValidationError("Quote posts need quoted text.");
  }
}

function isThreadReply(post: Pick<Post, "replyToId">): boolean {
  return post.replyToId !== null;
}

function assertDraftPublishedAt(
  status: Status,
  publishedAt: number | undefined,
): void {
  if (status === "draft" && publishedAt !== undefined) {
    throw new ValidationError("Drafts can't set a publish time.");
  }
}

export function createPostService(
  db: Database,
  config: {
    slugIdLength: number;
    databaseDialect?: DatabaseDialect;
  },
  siteId: string,
  paths: PathService | undefined,
  databaseSchema: DatabaseSchema = sqliteSchemaBundle,
): PostService {
  const resolvedPaths = paths ?? createPathService(db, siteId, databaseSchema);
  const { navItems, pathRegistry, posts, sites, threadCollections } =
    databaseSchema;
  const databaseDialect = config.databaseDialect ?? "sqlite";
  const usesBatchWrites = !supportsDrizzleTransaction(db, databaseDialect);

  /**
   * Column that carries the time axis selected by `PostFilters.sortBy`.
   * Sorting, year/month bucketing, and date-range filters all read it through
   * here so they can never drift onto different columns.
   */
  function timeAxisColumn(filters: Pick<PostFilters, "sortBy">) {
    if (filters.sortBy === "activity") return posts.lastActivityAt;
    if (filters.sortBy === "thread_updated") return posts.threadUpdatedAt;
    return posts.publishedAt;
  }

  /**
   * Thread order: the root first, then replies by creation time, then ID.
   *
   * The root leads whatever its own `createdAt` says. A reply can be older
   * than its root — a post moved into a Thread keeps its creation time, and an
   * export without `created` dates every post by publication — and ordering
   * on time alone would open such a Thread on a reply. Every surface that
   * reads the first post as the root would then lose it: the Thread page's
   * canonical URL, Featured, Collections, the feeds, and the reply guard's
   * idea of where the Thread ends. Every query that orders a Thread's posts
   * goes through here so they agree.
   *
   * @param direction - `desc` walks from the Thread's end back to its root
   * @returns ORDER BY terms, placed after any partitioning column
   * @example
   * db.select().from(posts).orderBy(posts.threadId, ...threadOrder());
   * sql`ROW_NUMBER() OVER (ORDER BY ${sql.join(threadOrder(), sql`, `)})`;
   */
  function threadOrder(direction: "asc" | "desc" = "asc"): SQL[] {
    const terms = threadSortKeys().map((key) => key.expr);
    return direction === "asc" ? terms : terms.map((term) => desc(term));
  }

  /**
   * {@link threadOrder} as paged sort keys, for walking one Thread with a
   * cursor. The one definition both read, so a page of a Thread and the
   * Thread page itself cannot order its posts differently.
   */
  /** Thread order; `encodeThreadPostsCursorAfter` writes the same tuple. */
  function threadSortKeys(): ListSortKey[] {
    return [
      {
        expr: sql<number>`CASE WHEN ${posts.replyToId} IS NULL THEN 0 ELSE 1 END`.mapWith(
          Number,
        ),
        direction: "asc",
        kind: "number",
      },
      {
        expr: sql<number>`${posts.createdAt}`.mapWith(Number),
        direction: "asc",
        kind: "number",
      },
      { expr: sql<string>`${posts.id}`, direction: "asc", kind: "id" },
    ];
  }

  /**
   * The calendar periods, on the site's wall clock, that the posts matching
   * `filters` fall in, with the time axis and condition that select them.
   * `null` when no post matches.
   *
   * Neither SQLite nor D1 knows IANA time zones, so the period boundaries are
   * worked out here from the earliest and latest matching post, and the query
   * sorts each row into one by comparing against them.
   */
  async function calendarPeriodsOf(
    filters: PostFilters,
    unit: "year" | "month",
    timeZone: string,
  ) {
    const axis = timeAxisColumn(filters);
    const where = and(...buildFilterConditions(filters), isNotNull(axis));
    const [span] = await db
      .select({
        from: sql<number | null>`min(${axis})`,
        to: sql<number | null>`max(${axis})`,
      })
      .from(posts)
      .where(where);
    if (span?.from == null || span.to == null) return null;
    const periods = calendarPeriodsIn(
      Number(span.from),
      Number(span.to),
      unit,
      timeZone,
    );
    return { expr: buildPeriodExpr(axis, periods), where };
  }

  /**
   * A column's period key: the latest of `periods` (oldest first, the first
   * beginning at or before every value) that begins at or before it. Every
   * branch reads the column, even with one period: Postgres refuses to group
   * or order by a bare constant. Boundaries and keys are generated digits,
   * written as literals because D1 takes at most 100 bound parameters and a
   * long archive has more month boundaries than that.
   */
  function buildPeriodExpr(
    column: SQLWrapper,
    periods: readonly CalendarPeriod[],
  ): SQL<string> {
    const branches = [...periods]
      .reverse()
      .map(
        (period) =>
          sql`WHEN ${column} >= ${sql.raw(String(period.start))} THEN ${sql.raw(`'${period.key}'`)}`,
      );
    return sql<string>`CASE ${sql.join(branches, sql` `)} END`;
  }

  /** Check if a slug is available (not used by posts or path_registry) */
  async function isSlugAvailable(slug: string): Promise<boolean> {
    return resolvedPaths.isPathAvailable(slug);
  }

  async function isSlugAvailableForPost(
    slug: string,
    excludePostId?: string,
  ): Promise<boolean> {
    const resolved = await resolvedPaths.resolve(slug);
    if (!resolved) return true;

    return Boolean(
      excludePostId &&
      resolved.kind === "slug" &&
      resolved.postId === excludePostId,
    );
  }

  async function pathExists(path: string): Promise<boolean> {
    const rows = await db
      .select({ id: pathRegistry.id })
      .from(pathRegistry)
      .where(
        and(
          eq(pathRegistry.siteId, siteId),
          eq(pathRegistry.path, normalizePath(path)),
        ),
      )
      .limit(1);
    return rows.length > 0;
  }

  /**
   * Recompute both Thread activity timestamps on the root from the Thread's
   * rows.
   *
   * - `lastActivityAt` — newest published post excluding quiet replies. This
   *   is "last announced" and drives Latest and the feeds.
   * - `threadUpdatedAt` — newest published post including quiet replies. This
   *   is "last changed" and drives the archive's updated sort.
   *
   * Both are derived, never accumulated, so a quiet reply stays quiet no
   * matter what later edits or deletions trigger a recalculation.
   *
   * @param rootId - Thread root post ID
   */
  async function recalculateThreadActivity(rootId: string): Promise<void> {
    const rootRows = await db
      .select({
        announcedAt: sql<number | null>`MAX(
          CASE
            WHEN ${posts.quietReply} THEN NULL
            ELSE ${posts.publishedAt}
          END
        )`.as("announced_at"),
        updatedAt: sql<number | null>`MAX(${posts.publishedAt})`.as(
          "thread_updated_at",
        ),
      })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.threadId, rootId),
          eq(posts.status, "published"),
        ),
      );

    const announcedAt = rootRows[0]?.announcedAt ?? null;
    const threadUpdatedAt = rootRows[0]?.updatedAt ?? null;
    const root = await db
      .select({ updatedAt: posts.updatedAt })
      .from(posts)
      .where(and(eq(posts.siteId, siteId), eq(posts.id, rootId)))
      .limit(1);

    const fallback = root[0]?.updatedAt ?? now();

    await db
      .update(posts)
      .set({
        lastActivityAt: announcedAt ?? fallback,
        threadUpdatedAt: threadUpdatedAt ?? fallback,
      })
      .where(and(eq(posts.siteId, siteId), eq(posts.id, rootId)));
  }

  function normalizeCollectionIds(collectionIds: readonly string[]): string[] {
    return [...new Set(collectionIds)];
  }

  /**
   * Resolve a Link post's preview from its URL and store it, replacing the
   * preview it had: the video thumbnail (with its kind and provider) and the
   * site's icon. Called when a post is created and when its URL or format
   * changes; any other format ends up with no preview.
   *
   * The page is fetched before anything changes, the new fields land in one
   * write, and only then are the old files deleted, so a failure at any step
   * leaves the post with one complete preview or none. Best-effort throughout:
   * a page that can't be read leaves the post without a preview, never
   * without the save.
   */
  async function refreshLinkPreview(
    post: Pick<
      Post,
      "id" | "format" | "url" | "previewImageKey" | "previewIconKey"
    >,
    storage: StorageDriver | null | undefined,
  ): Promise<void> {
    const previousKeys = [post.previewImageKey, post.previewIconKey];
    const preview =
      storage && post.format === "link" && post.url
        ? await resolveLinkPreview(post.url)
        : null;
    if (!preview && previousKeys.every((key) => !key)) return;

    const [imageKey, iconKey] = await Promise.all([
      preview?.image
        ? storePreviewFile(post.id, "", preview.image, storage)
        : null,
      preview?.icon
        ? storePreviewFile(post.id, "icon-", preview.icon, storage)
        : null,
    ]);

    try {
      await db
        .update(posts)
        .set({
          previewImageKey: imageKey,
          previewKind: imageKey ? (preview?.kind ?? null) : null,
          previewProvider: imageKey ? (preview?.provider ?? null) : null,
          previewIconKey: iconKey,
        })
        .where(and(eq(posts.siteId, siteId), eq(posts.id, post.id)));
    } catch {
      await deletePreviewFiles([imageKey, iconKey], storage);
      return;
    }
    await deletePreviewFiles(previousKeys, storage);
  }

  /** Store one preview file under a fresh key; null when storing fails. */
  async function storePreviewFile(
    postId: string,
    prefix: string,
    file: LinkPreviewImage,
    storage: StorageDriver | null | undefined,
  ): Promise<string | null> {
    if (!storage) return null;
    const key = getPreviewStorageKey(
      siteId,
      postId,
      `${prefix}${generateRandomId(8)}`,
      file.ext,
    );
    try {
      await storage.put(key, file.bytes, { contentType: file.contentType });
      return key;
    } catch {
      return null;
    }
  }

  /** Delete a post's preview files from storage. Best-effort. */
  async function deletePreviewFiles(
    keys: readonly (string | null | undefined)[],
    storage: StorageDriver | null | undefined,
  ): Promise<void> {
    if (!storage) return;
    for (const key of keys) {
      if (!key) continue;
      try {
        await storage.delete(key);
      } catch {
        // Best-effort cleanup
      }
    }
  }

  function buildCollectionMembershipCondition(
    collectionIds: readonly string[],
  ): SQL<unknown> {
    const uniqueCollectionIds = normalizeCollectionIds(collectionIds);
    const firstCollectionId = uniqueCollectionIds[0];
    if (!firstCollectionId) {
      return sql`0 = 1`;
    }

    return uniqueCollectionIds.length === 1
      ? eq(threadCollections.collectionId, firstCollectionId)
      : inArray(threadCollections.collectionId, uniqueCollectionIds);
  }

  function buildThreadCollectionSubqueryCondition(
    collectionIds: readonly string[],
  ): SQL<unknown> {
    const uniqueCollectionIds = normalizeCollectionIds(collectionIds);
    if (uniqueCollectionIds.length === 0) {
      return sql`0 = 1`;
    }

    const placeholders = uniqueCollectionIds.map(
      (collectionId) => sql`${collectionId}`,
    );
    return sql`${posts.threadId} IN (
      SELECT thread_id
      FROM thread_collection
      WHERE site_id = ${siteId}
        AND collection_id IN (${sql.join(placeholders, sql`, `)})
    )`;
  }

  /**
   * Load a Post and assert it can carry a translation group.
   *
   * Groups live on Thread roots only, and both sides must belong to this site.
   * These two rules replace the table CHECK the SQLite schema cannot add, so
   * every write path that touches `translation_group_id` goes through here.
   */
  async function requireTranslatableRoot(
    postId: string,
  ): Promise<typeof posts.$inferSelect> {
    const rows = await db
      .select()
      .from(posts)
      .where(and(eq(posts.siteId, siteId), eq(posts.id, postId)))
      .limit(1);
    const row = rows[0];
    if (!row) {
      throw new NotFoundError("Post");
    }
    if (row.threadId !== row.id) {
      throw new ValidationError(
        "Translations link whole threads. Use the thread's first post.",
      );
    }
    return row;
  }

  /** Reject a language another Post in the same translation group already holds. */
  async function assertTranslationLanguageFree(
    groupId: string,
    language: string,
    excludePostId?: string,
  ): Promise<void> {
    const rows = await db
      .select({ id: posts.id, title: posts.title })
      .from(posts)
      .where(
        and(
          eq(posts.siteId, siteId),
          eq(posts.translationGroupId, groupId),
          eq(posts.language, language),
        ),
      )
      .limit(2);
    const clash = rows.find((row) => row.id !== excludePostId);
    if (clash) {
      // The language's own name, not its tag: this message is shown to the
      // author, and "简体中文" is what they picked in the menu — "zh-Hans" is
      // an implementation detail they never chose.
      const languageName = getOrBuildEntry(language).native;
      throw new ConflictError(
        clash.title
          ? `"${clash.title}" is already the ${languageName} version in this translation group. Unlink it first, or pick another language.`
          : `Another post is already the ${languageName} version in this translation group. Unlink it first, or pick another language.`,
      );
    }
  }

  /** Build dimension/slice predicates (reused across flat AND and `anyOf` OR branches). */
  function buildSliceConditions(
    slice: PostFilters,
    outerFilters: PostFilters,
  ): SQL[] {
    const conditions: SQL[] = [];
    const effectiveVisibility = buildEffectiveVisibilityExpr(posts, siteId);

    if (slice.visibility !== undefined) {
      conditions.push(sql`${effectiveVisibility} = ${slice.visibility}`);
    }
    if (slice.archiveVisibilities && slice.archiveVisibilities.length > 0) {
      const visParts = slice.archiveVisibilities.map((v) =>
        v === "featured"
          ? sql`${posts.featuredAt} IS NOT NULL`
          : sql`${effectiveVisibility} = ${v}`,
      );
      const combined = visParts.length === 1 ? visParts[0] : or(...visParts);
      if (combined) conditions.push(combined);
    }
    if (slice.pinned !== undefined) {
      conditions.push(
        slice.pinned
          ? sql`${posts.pinnedAt} IS NOT NULL`
          : isNull(posts.pinnedAt),
      );
    }
    if (slice.featured !== undefined) {
      conditions.push(
        slice.featured
          ? sql`${posts.featuredAt} IS NOT NULL`
          : isNull(posts.featuredAt),
      );
    }
    if (slice.format) {
      conditions.push(eq(posts.format, slice.format));
    }
    if (slice.formats && slice.formats.length > 0) {
      conditions.push(inArray(posts.format, slice.formats));
    }
    if (slice.collectionIds !== undefined) {
      conditions.push(
        buildThreadCollectionSubqueryCondition(slice.collectionIds),
      );
    } else if (slice.collectionId !== undefined) {
      conditions.push(
        buildThreadCollectionSubqueryCondition([slice.collectionId]),
      );
    }
    if (slice.threadId) {
      conditions.push(eq(posts.threadId, slice.threadId));
    }
    if (slice.ids !== undefined) {
      conditions.push(inArray(posts.id, slice.ids));
    }
    if (slice.publishedAfter !== undefined) {
      conditions.push(sql`${posts.publishedAt} >= ${slice.publishedAfter}`);
    }
    if (slice.publishedBefore !== undefined) {
      conditions.push(sql`${posts.publishedAt} < ${slice.publishedBefore}`);
    }
    if (slice.axisAfter !== undefined || slice.axisBefore !== undefined) {
      const axis = timeAxisColumn(outerFilters);
      if (slice.axisAfter !== undefined) {
        conditions.push(sql`${axis} >= ${slice.axisAfter}`);
      }
      if (slice.axisBefore !== undefined) {
        conditions.push(sql`${axis} < ${slice.axisBefore}`);
      }
    }
    if (slice.timeRanges && slice.timeRanges.length > 0) {
      const sortAxis = timeAxisColumn(outerFilters);
      const rangeClauses = slice.timeRanges.map((range) => {
        const col = range.axis === "sort" ? sortAxis : posts.publishedAt;
        return sql`(${col} >= ${range.after} AND ${col} < ${range.before})`;
      });
      const combined =
        rangeClauses.length === 1 ? rangeClauses[0] : or(...rangeClauses);
      if (combined) conditions.push(combined);
    }
    if (slice.mediaKinds && slice.mediaKinds.length > 0) {
      const placeholders = slice.mediaKinds.map((k) => sql`${k}`);
      conditions.push(
        sql`${posts.id} IN (
          SELECT post_id
          FROM media
          WHERE site_id = ${siteId}
            AND media_kind IN (${sql.join(placeholders, sql`, `)})
        )`,
      );
    }
    if (slice.hasMedia !== undefined) {
      const mediaExists = sql`EXISTS (
        SELECT 1
        FROM media
        WHERE site_id = ${siteId}
          AND post_id = ${posts.id}
      )`;
      conditions.push(slice.hasMedia ? mediaExists : sql`NOT ${mediaExists}`);
    }
    if (slice.hasTitle !== undefined) {
      if (slice.hasTitle) {
        conditions.push(
          sql`${posts.title} IS NOT NULL AND ${posts.title} != ''`,
        );
      } else {
        conditions.push(sql`(${posts.title} IS NULL OR ${posts.title} = '')`);
      }
    }
    if (slice.hasRating !== undefined) {
      conditions.push(
        slice.hasRating ? isNotNull(posts.rating) : isNull(posts.rating),
      );
    }
    if (slice.hasReplies !== undefined) {
      // Same notion of "reply" as getReplyCounts: published posts in the
      // thread with reply_to_id set.
      const repliesExist = sql`EXISTS (
        SELECT 1
        FROM post AS reply
        WHERE reply.site_id = ${siteId}
          AND reply.thread_id = ${posts.id}
          AND reply.reply_to_id IS NOT NULL
          AND reply.status = 'published'
      )`;
      conditions.push(
        slice.hasReplies ? repliesExist : sql`NOT ${repliesExist}`,
      );
    }
    if (slice.anyOf && slice.anyOf.length > 0) {
      const branchClauses = slice.anyOf
        .map((branch) => {
          const branchParts = buildSliceConditions(branch, outerFilters);
          if (branchParts.length === 0) return undefined;
          return branchParts.length === 1
            ? branchParts[0]
            : and(...branchParts);
        })
        .filter((clause): clause is SQL => clause !== undefined);
      if (branchClauses.length === 1 && branchClauses[0]) {
        conditions.push(branchClauses[0]);
      } else if (branchClauses.length > 1) {
        const disjunct = or(...branchClauses);
        if (disjunct) conditions.push(disjunct);
      }
    }

    return conditions;
  }

  /** Build WHERE conditions from filters (shared by list and count) */
  function buildFilterConditions(filters: PostFilters) {
    const conditions: SQL[] = [
      eq(posts.siteId, siteId),
      ...buildReaderVisibilityConditions(posts, siteId, {
        status: filters.status,
        listedForReader: filters.listedForReader,
        excludeLatestHidden: filters.excludeLatestHidden,
        lang: filters.lang,
      }),
    ];

    if (filters.excludeReplies) {
      conditions.push(isNull(posts.replyToId));
    }

    conditions.push(...buildSliceConditions(filters, filters));

    return conditions;
  }

  /**
   * How `list()` orders a set of filters.
   *
   * A Featured list runs newest-published-first whatever `sortOrder` and
   * `sortBy` say. It is that order and no variant of it, so a cursor moves
   * between a Featured list and any other newest-published one. Everything
   * else takes both from the filters, defaulting to newest by announced
   * activity.
   */
  function resolveListSort(filters: PostFilters): ListSort {
    const pinned = !filters.ignorePinnedSort;
    if (filters.featured) {
      return { order: "newest", axis: "published", pinned };
    }
    return {
      order: filters.sortOrder ?? "newest",
      axis: filters.sortBy ?? "activity",
      pinned,
    };
  }

  /**
   * The sort mode a cursor records. Two requests share a mode exactly when
   * their ORDER BY reads the same keys in the same directions, so a position
   * taken in one resumes the other.
   */
  function listSortMode(sort: ListSort): string {
    return `${sort.order}:${sort.axis}:${sort.pinned ? "pinned" : "unpinned"}`;
  }

  /**
   * Where a Post sits on one of `list()`'s time axes. See `PostFilters.sortBy`.
   *
   * On the activity axis a draft, which has announced nothing, sits at its last
   * edit. When the status filter already settles which case applies, only
   * that column is read.
   */
  function listAxisExpr(
    axis: ListSort["axis"],
    status: Status | undefined,
  ): SQL {
    switch (axis) {
      case "published":
        return sql`coalesce(${posts.publishedAt}, ${posts.createdAt})`;
      case "thread_updated":
        return sql`${posts.threadUpdatedAt}`;
      case "activity":
        if (status === "draft") return sql`${posts.updatedAt}`;
        if (status === "published") return sql`${posts.lastActivityAt}`;
        return sql`CASE
          WHEN ${posts.status} = 'draft' THEN ${posts.updatedAt}
          ELSE ${posts.lastActivityAt}
        END`;
    }
  }

  /**
   * `list()`'s sort keys, in ORDER BY order — the one definition of it.
   *
   * The ORDER BY, the keyset condition that resumes after a cursor, and the
   * values a cursor records are all built from this list, so they cannot read
   * different expressions. Two of them used to, and a page boundary then
   * skipped or repeated Posts.
   *
   * Every nullable key is wrapped in `coalesce(…, -1)`. SQLite sorts NULLs
   * last under DESC and Postgres sorts them first, and a keyset comparison
   * against NULL is never true on either; with the wrap both engines order,
   * compare, and return the same values. The Post ID ends every list, so no
   * two rows share a tuple.
   */
  function listSortKeys(
    sort: ListSort,
    status: Status | undefined,
  ): ListSortKey[] {
    const numberKey = (expr: SQL, direction: "asc" | "desc"): ListSortKey => ({
      expr: sql<number>`coalesce(${expr}, -1)`.mapWith(Number),
      direction,
      kind: "number",
    });
    const ratingKey = (expr: SQL, direction: "asc" | "desc"): ListSortKey => ({
      expr: sql<number>`coalesce(${expr}, -1)`.mapWith(Number),
      direction,
      kind: "rating",
    });
    const idKey = (direction: "asc" | "desc"): ListSortKey => ({
      expr: sql<string>`${posts.id}`,
      direction,
      kind: "id",
    });
    const pinnedKeys = sort.pinned
      ? [numberKey(sql`${posts.pinnedAt}`, "desc")]
      : [];
    const time = listAxisExpr(sort.axis, status);

    // One case per order and no default: an order added to `SortOrder`
    // doesn't compile until it has keys, rather than falling into another's.
    switch (sort.order) {
      case "oldest":
        return [...pinnedKeys, numberKey(time, "asc"), idKey("asc")];
      case "rating_desc":
        // Ratings run 0.5 to 5, so -1 puts unrated Posts after every rated one.
        return [
          ...pinnedKeys,
          ratingKey(sql`${posts.rating}`, "desc"),
          numberKey(time, "desc"),
          idKey("desc"),
        ];
      case "newest":
        return [...pinnedKeys, numberKey(time, "desc"), idKey("desc")];
    }
  }

  function listOrderBy(keys: readonly ListSortKey[]): SQL[] {
    return keys.map((key) =>
      key.direction === "desc" ? desc(key.expr) : asc(key.expr),
    );
  }

  /** The sort keys as select fields, `k0`, `k1`, …, in ORDER BY order. */
  function listSortKeyFields(
    keys: readonly ListSortKey[],
  ): Record<string, SQL> {
    return Object.fromEntries(
      keys.map((key, index) => [`k${index}`, key.expr]),
    );
  }

  /** Read back the tuple {@link listSortKeyFields} selected. */
  function readListSortKeyValues(
    keys: readonly ListSortKey[],
    fields: Record<string, unknown>,
  ): PostListCursorValue[] {
    return keys.map((key, index) => {
      const value = fields[`k${index}`];
      if (key.kind === "number") {
        if (typeof value === "number" && Number.isSafeInteger(value)) {
          return value;
        }
      } else if (key.kind === "rating") {
        if (
          typeof value === "number" &&
          Number.isFinite(value) &&
          (value === -1 ||
            (value >= 0.5 && value <= 5 && Number.isInteger(value * 2)))
        ) {
          return value;
        }
      } else if (typeof value === "string") {
        return value;
      }
      throw new Error(`Sort key ${index} read back as ${String(value)}`);
    });
  }

  function buildLexicographicCursorCondition(
    keys: [CursorSortKey, ...CursorSortKey[]],
  ): SQL<unknown> {
    const [first, ...rest] = keys;
    const comparison =
      first.direction === "desc"
        ? sql`${first.expr} < ${first.value}`
        : sql`${first.expr} > ${first.value}`;

    if (rest.length === 0) {
      return comparison;
    }

    return sql`(
      ${comparison}
      OR (${first.expr} = ${first.value} AND ${buildLexicographicCursorCondition(
        rest as [CursorSortKey, ...CursorSortKey[]],
      )})
    )`;
  }

  /** Rows strictly after `values` in the order `keys` describe. */
  function buildListKeysetCondition(
    keys: readonly ListSortKey[],
    values: readonly PostListCursorValue[],
  ): SQL<unknown> {
    const cursorKeys = keys.map((key, index): CursorSortKey => {
      const value = values[index];
      if (value === undefined) {
        throw new Error(`Cursor holds no value for sort key ${index}`);
      }
      return { direction: key.direction, expr: key.expr, value };
    });
    const [first, ...rest] = cursorKeys;
    if (!first) {
      throw new Error("A list has at least one sort key");
    }
    return buildLexicographicCursorCondition([first, ...rest]);
  }

  /**
   * The position a cursor names, as the tuple of sort-key values after which
   * the page starts. The cursor must come from a list in the same order.
   */
  function resolveListCursor(
    cursor: string,
    sort: ListSort,
    keys: readonly ListSortKey[],
  ): PostListCursorValue[] {
    return decodePostListCursor(cursor, {
      mode: listSortMode(sort),
      kinds: keys.map((key) => key.kind),
    });
  }

  function toPost(
    row: typeof posts.$inferSelect,
    slug: string,
    visibility: string,
  ): Post {
    return {
      id: row.id,
      siteId: row.siteId,
      format: ensurePostFormat(row.format, Error),
      status: ensurePostStatus(row.status, Error),
      visibility: ensurePostVisibility(visibility, Error),
      pinnedAt: row.pinnedAt,
      featuredAt: row.featuredAt,
      slug,
      title: row.title,
      url: row.url,
      body: row.body,
      bodyHtml: resolvePostBodyHtml({
        id: row.id,
        body: row.body,
        bodyHtml: row.bodyHtml,
        bodyHtmlVersion: row.bodyHtmlVersion,
      }),
      bodyText: row.bodyText,
      quoteText: row.quoteText,
      summary: row.summary,
      rating: ensurePostRating(row.rating, Error),
      previewImageKey: row.previewImageKey,
      previewKind: row.previewKind,
      previewProvider: row.previewProvider,
      previewIconKey: row.previewIconKey,
      replyToId: row.replyToId,
      threadId: row.threadId,
      language: row.language,
      translationGroupId: row.translationGroupId,
      quietReply: row.quietReply,
      publishedAt: row.publishedAt,
      lastActivityAt: row.lastActivityAt ?? row.publishedAt ?? row.updatedAt,
      threadUpdatedAt:
        row.threadUpdatedAt ??
        row.lastActivityAt ??
        row.publishedAt ??
        row.updatedAt,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    };
  }

  /**
   * A post row together with what turning it into a {@link Post} takes from
   * other rows: its slug, from `path_registry`, and its Thread's visibility,
   * which a reply inherits from the root (a reply's own column is null).
   *
   * Both ride along as correlated subqueries, so reading posts is one
   * statement. On D1 each follow-up lookup was one more round trip on every
   * page that shows a post.
   *
   * The outer columns are written out rather than interpolated: Drizzle only
   * qualifies projection columns when the query has a join, so `${posts.id}`
   * would render as a bare "id" and bind to the subquery's own table.
   */
  const hydratedPostColumns = {
    ...getTableColumns(posts),
    slug: sql<string | null>`(
      SELECT post_slug.path
      FROM path_registry AS post_slug
      WHERE post_slug.site_id = ${siteId}
        AND post_slug.post_id = "post"."id"
        AND post_slug.kind = 'slug'
    )`.as("post_slug"),
    threadVisibility: sql<string | null>`(
      SELECT thread_root.visibility
      FROM post AS thread_root
      WHERE thread_root.site_id = ${siteId}
        AND thread_root.id = "post"."thread_id"
    )`.as("thread_visibility"),
  };

  type HydratedPostRow = typeof posts.$inferSelect & {
    slug: string | null;
    threadVisibility: string | null;
  };

  /**
   * Turn a row read with {@link hydratedPostColumns} into a `Post`.
   *
   * Null for a row with no slug — a Post with no address — or with no
   * visibility on its Thread root.
   */
  function hydratePost(row: HydratedPostRow | undefined): Post | null {
    if (!row?.slug) return null;
    const visibility = row.threadVisibility ?? row.visibility;
    if (!visibility) return null;
    return toPost(row, row.slug, visibility);
  }

  function hydratePosts(rows: HydratedPostRow[]): Post[] {
    return rows
      .map((row) => hydratePost(row))
      .filter((post): post is Post => post !== null);
  }

  async function hydratePostsById(ids: string[]): Promise<Map<string, Post>> {
    const result = new Map<string, Post>();
    const uniqueIds = [...new Set(ids)];

    if (uniqueIds.length === 0) {
      return result;
    }

    const rows = await batchQueryRows(uniqueIds, (chunk) =>
      db
        .select(hydratedPostColumns)
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            inArray(posts.id, chunk),
            eq(posts.status, "published"),
          ),
        ),
    );

    for (const post of hydratePosts(rows)) {
      result.set(post.id, post);
    }

    return result;
  }

  function buildThreadRootPageConditions(options?: ThreadRootPageOptions) {
    const conditions: SQL[] = [
      eq(posts.siteId, siteId),
      ...buildReaderVisibilityConditions(posts, siteId, options ?? {}),
    ];
    if (options?.publishedBefore !== undefined) {
      conditions.push(
        sql`${posts.publishedAt} < ${options.publishedBefore}`,
        sql`EXISTS (
          SELECT 1
          FROM post AS publication_root
          WHERE publication_root.site_id = ${siteId}
            AND publication_root.id = ${posts.threadId}
            AND publication_root.published_at < ${options.publishedBefore}
        )`,
      );
    }
    if (options?.rootFormat) {
      conditions.push(sql`EXISTS (
        SELECT 1
        FROM post AS collection_root
        WHERE collection_root.site_id = ${siteId}
          AND collection_root.id = ${posts.threadId}
          AND collection_root.format = ${options.rootFormat}
      )`);
    }
    if (options?.hasRating) {
      conditions.push(isNotNull(posts.rating));
    }
    if (options?.threadIds !== undefined) {
      conditions.push(inArray(posts.threadId, options.threadIds));
    }
    if (options?.rootFilters) {
      // Uncorrelated: the inner `post` shadows the outer one, so every column
      // the filters name reads the root row being matched.
      conditions.push(
        inArray(
          posts.threadId,
          db
            .select({ id: posts.id })
            .from(posts)
            .where(
              and(
                ...buildFilterConditions({
                  ...options.rootFilters,
                  excludeReplies: true,
                }),
              ),
            ),
        ),
      );
    }

    return conditions;
  }

  /**
   * Thread activity timestamp used to order collection threads.
   *
   * Rows here are Thread *members* grouped by thread_id, so the definition is
   * reached through a subquery to the root. The outer MAX only collapses the
   * group — the subquery returns one value per thread. The outer COALESCE
   * covers a member whose root row is missing.
   */
  function buildCollectionThreadActivityExpr(alias: string) {
    return sql<number>`MAX(
      COALESCE(
        (
          SELECT ${buildRootActivityExpr(rootActivityColumns("root"))}
          FROM post AS root
          WHERE root.site_id = ${siteId}
            AND root.id = ${posts.threadId}
        ),
        ${posts.publishedAt},
        ${posts.updatedAt}
      )
    )`.as(alias);
  }

  /**
   * The sort mode a collection cursor records. Distinct from every
   * {@link listSortMode}: a collection orders Threads by its own pins, so a
   * position in `list()` never resumes a collection or the other way round.
   */
  function collectionThreadSortMode(order: CollectionSortOrder): string {
    return `collection:${order}`;
  }

  /**
   * A collection's matching Threads, one row per Thread with its sort keys as
   * columns, those keys in ORDER BY order, and the sort mode a cursor taken
   * in that order records — the one definition of how a collection orders
   * its Threads. `options.sortOrder` defaults to `newest`.
   *
   * The keys are aggregates over the Thread's matching members, computed once
   * in the grouped subquery; the ORDER BY, the keyset condition that resumes
   * after a cursor, and the values a cursor records all read the subquery's
   * columns through `keys`. As in {@link listSortKeys}, no key is ever NULL,
   * so SQLite and Postgres order and compare alike: a missing pin, rating, or
   * publication time folds to -1, and Thread activity falls back to the
   * member's own times.
   *
   * - `newest`: pinned in the collection first, then Thread activity, newest
   *   first.
   * - `oldest`: pinned first, then the Thread's first publication, oldest
   *   first. A new reply doesn't move a Thread.
   * - `rating_desc`: pinned first, then the Thread's highest rating (unrated
   *   last, since ratings run 1 to 5), then Thread activity.
   *
   * The Thread root ID ends every order, so no two rows share a tuple.
   */
  function buildCollectionThreadSort(
    collectionIds: string[],
    options: CollectionThreadRootPageOptions,
  ) {
    const order = options.sortOrder ?? "newest";
    const conditions = [
      ...buildThreadRootPageConditions(options),
      buildCollectionMembershipCondition(collectionIds),
    ];

    const sortedThreads = db
      .select({
        threadId: posts.threadId,
        collectionPinnedAt:
          sql<number>`MAX(coalesce(${threadCollections.pinnedAt}, -1))`.as(
            "collection_pinned_at",
          ),
        firstPublishedAt:
          sql<number>`coalesce(MIN(${posts.publishedAt}), -1)`.as(
            "first_published_at",
          ),
        threadActivityAt:
          buildCollectionThreadActivityExpr("thread_activity_at"),
        ratingValue: sql<number>`MAX(coalesce(${posts.rating}, -1))`.as(
          "rating_value",
        ),
      })
      .from(posts)
      .innerJoin(
        threadCollections,
        and(
          eq(threadCollections.siteId, posts.siteId),
          eq(threadCollections.threadId, posts.threadId),
        ),
      )
      .where(and(...conditions))
      .groupBy(posts.threadId)
      .as("collection_thread_sort");

    const numberKey = (
      column: SQLWrapper,
      direction: "asc" | "desc",
    ): ListSortKey => ({
      expr: sql<number>`${column}`.mapWith(Number),
      direction,
      kind: "number",
    });
    const idKey = (direction: "asc" | "desc"): ListSortKey => ({
      expr: sql<string>`${sortedThreads.threadId}`,
      direction,
      kind: "id",
    });
    const pinned = numberKey(sortedThreads.collectionPinnedAt, "desc");
    const activity = numberKey(sortedThreads.threadActivityAt, "desc");

    // One case per order and no default, as in `listSortKeys`.
    const keys = ((): ListSortKey[] => {
      switch (order) {
        case "oldest":
          return [
            pinned,
            numberKey(sortedThreads.firstPublishedAt, "asc"),
            idKey("asc"),
          ];
        case "rating_desc":
          return [
            pinned,
            {
              expr: sql<number>`${sortedThreads.ratingValue}`.mapWith(Number),
              direction: "desc",
              kind: "rating",
            },
            activity,
            idKey("desc"),
          ];
        case "newest":
          return [pinned, activity, idKey("desc")];
      }
    })();

    return { sortedThreads, keys, mode: collectionThreadSortMode(order) };
  }

  /**
   * The position a collection cursor names, as the tuple of sort-key values
   * after which the page starts.
   */
  function resolveCollectionThreadCursor(
    cursor: string,
    sort: ReturnType<typeof buildCollectionThreadSort>,
  ): PostListCursorValue[] {
    return decodePostListCursor(cursor, {
      mode: sort.mode,
      kinds: sort.keys.map((key) => key.kind),
    });
  }

  function isMediaAttachmentInput(
    attachment: PostAttachmentInput,
  ): attachment is Extract<PostAttachmentInput, { type: "media" }> {
    return attachment.type === "media";
  }

  /** IDs of the uploaded media that attachment inputs reference. */
  function referencedMediaIds(
    attachments: PostAttachmentInput[] | undefined,
  ): string[] {
    return (attachments ?? [])
      .filter(isMediaAttachmentInput)
      .map((attachment) => attachment.mediaId);
  }

  async function createAttachmentMediaIds(
    attachments: PostAttachmentInput[],
    deps: PostAttachmentDeps,
    postId?: string,
  ) {
    if (attachments.length > MAX_MEDIA_ATTACHMENTS) {
      throw new ValidationError(
        `Posts allow at most ${MAX_MEDIA_ATTACHMENTS} attachments`,
      );
    }

    const orderedMediaIds: string[] = [];
    const createdTextMediaIds: string[] = [];
    await deps.media.validateIds(referencedMediaIds(attachments), postId);

    try {
      for (const attachment of attachments) {
        if (isMediaAttachmentInput(attachment)) {
          orderedMediaIds.push(attachment.mediaId);
          continue;
        }

        const created = await deps.media.createTextAttachment(attachment, {
          storage: deps.storage,
          storageDriver: deps.storageDriver,
          maxFileSizeMB: deps.maxFileSizeMB,
        });
        orderedMediaIds.push(created.id);
        createdTextMediaIds.push(created.id);
      }
    } catch (error) {
      await cleanupCreatedTextAttachments(createdTextMediaIds, deps);
      throw error;
    }

    return { orderedMediaIds, createdTextMediaIds };
  }

  async function applyAttachmentAltUpdates(
    attachments: PostAttachmentInput[],
    deps: PostAttachmentDeps,
  ) {
    const altUpdates = attachments
      .filter(isMediaAttachmentInput)
      .filter((attachment) => attachment.alt !== undefined)
      .map((attachment) =>
        deps.media.updateAlt(attachment.mediaId, attachment.alt ?? ""),
      );

    await Promise.all(altUpdates);
  }

  async function cleanupCreatedTextAttachments(
    mediaIds: string[],
    deps: PostAttachmentDeps,
  ) {
    if (mediaIds.length === 0) return;
    await deps.media.deleteByIds(mediaIds, deps.storage).catch(() => undefined);
  }

  async function getCollectionIdsForThread(
    threadId: string,
  ): Promise<string[]> {
    const rows = await db
      .select({ collectionId: threadCollections.collectionId })
      .from(threadCollections)
      .where(
        and(
          eq(threadCollections.siteId, siteId),
          eq(threadCollections.threadId, threadId),
        ),
      );

    return rows.map((row) => row.collectionId);
  }

  async function getThreadCollectionEntries(threadId: string): Promise<
    Map<
      string,
      {
        createdAt: number;
        pinnedAt: number | null;
      }
    >
  > {
    const rows = await db
      .select({
        collectionId: threadCollections.collectionId,
        createdAt: threadCollections.createdAt,
        pinnedAt: threadCollections.pinnedAt,
      })
      .from(threadCollections)
      .where(
        and(
          eq(threadCollections.siteId, siteId),
          eq(threadCollections.threadId, threadId),
        ),
      );
    return new Map(
      rows.map((row) => [
        row.collectionId,
        { createdAt: row.createdAt, pinnedAt: row.pinnedAt },
      ]),
    );
  }

  function buildRollbackUpdate(
    post: Post,
    collectionIds: string[],
  ): UpdatePost {
    return {
      format: post.format,
      title: post.title,
      body: post.body ?? null,
      slug: post.slug,
      status: post.status,
      visibility: post.visibility,
      pinned: post.pinnedAt !== null,
      featured: post.featuredAt !== null,
      url: post.url,
      quoteText: post.quoteText,
      rating: post.rating,
      collectionIds,
      publishedAt: post.publishedAt ?? undefined,
    };
  }

  return {
    async getById(id) {
      const result = await db
        .select(hydratedPostColumns)
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.id, id)))
        .limit(1);
      return hydratePost(result[0]);
    },

    async getByIds(ids) {
      const uniqueIds = [...new Set(ids)];
      if (uniqueIds.length === 0) return [];
      const rows = await batchQueryRows(uniqueIds, (chunk) =>
        db
          .select(hydratedPostColumns)
          .from(posts)
          .where(and(eq(posts.siteId, siteId), inArray(posts.id, chunk))),
      );
      const byId = new Map<string, Post>();
      for (const row of rows) {
        const post = hydratePost(row);
        if (post) byId.set(post.id, post);
      }
      return uniqueIds
        .map((id) => byId.get(id))
        .filter((post): post is Post => post !== undefined);
    },

    async getWithCanonicalAlias(postId) {
      // The oldest alias is the post's address, as feeds, the sitemap, and
      // the export name it: a second custom URL is another way in, not a new
      // identity. Ties within a second fall to the lower id, not to the
      // storage engine's order.
      const rows = await db
        .select({
          ...hydratedPostColumns,
          canonicalAlias: sql<string | null>`(
            SELECT post_alias.path
            FROM path_registry AS post_alias
            WHERE post_alias.site_id = ${siteId}
              AND post_alias.post_id = "post"."id"
              AND post_alias.kind = 'alias'
            ORDER BY post_alias.created_at, post_alias.id
            LIMIT 1
          )`.as("canonical_alias"),
        })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.id, postId)))
        .limit(1);

      const row = rows[0];
      // A Post with no slug row has no address, which is what `hydratePost`
      // says by returning null for it.
      const post = hydratePost(row);
      if (!row || !post) return null;
      return {
        post,
        canonicalAlias: row.canonicalAlias ? `/${row.canonicalAlias}` : null,
      };
    },

    async getBySlug(slug) {
      const resolved = await resolvedPaths.resolve(slug);
      if (!resolved || resolved.kind !== "slug" || !resolved.postId) {
        return null;
      }
      const result = await db
        .select(hydratedPostColumns)
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.id, resolved.postId)))
        .limit(1);
      return hydratePost(result[0]);
    },

    async suggestSlug(input) {
      return generatePostSlug({
        slug: input.slug,
        title: input.title,
        idLength: config.slugIdLength,
        isAvailable: (candidate) =>
          isSlugAvailableForPost(candidate, input.excludePostId),
      });
    },

    async checkSlugAvailability(slug, excludePostId) {
      const issue = getSlugValidationIssue(slug);
      if (issue === "invalid") {
        throw new ValidationError("Slug contains invalid characters");
      }
      if (issue === "reserved") {
        throw new ValidationError("Slug is reserved");
      }

      return isSlugAvailableForPost(slug, excludePostId);
    },

    async list(filters = {}) {
      const keys = listSortKeys(resolveListSort(filters), filters.status);
      const conditions = buildFilterConditions(filters);

      let query = db
        .select(hydratedPostColumns)
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(...listOrderBy(keys))
        .limit(filters.limit ?? 100);

      if (filters.offset !== undefined) {
        query = query.offset(filters.offset) as typeof query;
      }

      const rows = await query;
      return hydratePosts(rows);
    },

    async listPage(filters, { cursor, limit }) {
      const sort = resolveListSort(filters);
      const keys = listSortKeys(sort, filters.status);
      const conditions = buildFilterConditions(filters);
      // An empty cursor has always meant the first page — a client that sends
      // `?cursor=` before it has one keeps working.
      if (cursor) {
        conditions.push(
          buildListKeysetCondition(keys, resolveListCursor(cursor, sort, keys)),
        );
      }

      // One row past the page says whether another page exists, so the last
      // page carries a null cursor rather than one that leads to an empty page.
      const rows = await db
        .select({ post: hydratedPostColumns, sortKey: listSortKeyFields(keys) })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(...listOrderBy(keys))
        .limit(limit + 1);

      const pageRows = rows.slice(0, limit);
      // The cursor comes from the last row read, not the last Post returned:
      // hydration drops a row it can't give a slug, and a page cut short that
      // way must not end the walk.
      const lastRow = pageRows[pageRows.length - 1];
      const nextCursor =
        rows.length > limit && lastRow
          ? encodePostListCursor(
              listSortMode(sort),
              readListSortKeyValues(keys, lastRow.sortKey),
            )
          : null;

      return {
        posts: hydratePosts(pageRows.map((row) => row.post)),
        nextCursor,
      };
    },

    async listForSitemap({ afterId, limit }) {
      // Share the filter conditions with `list()` so visibility/reply/deleted
      // semantics stay consistent if they ever change.
      const conditions = buildFilterConditions({
        status: "published",
        listedForReader: true,
        excludeReplies: true,
      });
      if (afterId !== undefined) {
        conditions.push(sql`${posts.id} > ${afterId}`);
      }

      // `lastmod` describes the page, and a Thread root's page renders its
      // replies too — so an added or edited reply changes it even though the
      // root row is untouched. Unlike ordering, edits do count here: the page
      // really did change. Mirrors `articleModifiedTime` in lib/post-display.
      //
      // The outer columns are written out rather than interpolated: Drizzle
      // only qualifies projection columns when the query has a join, so
      // `${posts.id}` would render as a bare "id" here and bind to the
      // subquery's own alias instead of correlating to the outer row.
      const threadModifiedAt = sql<number>`COALESCE(
        (
          SELECT MAX(member.updated_at)
          FROM post AS member
          WHERE member.site_id = ${siteId}
            AND member.thread_id = "post"."id"
            AND member.status = 'published'
        ),
        "post"."updated_at"
      )`;

      const rows = await db
        .select({
          id: posts.id,
          updatedAt: threadModifiedAt,
          featuredAt: posts.featuredAt,
          language: posts.language,
          translationGroupId: posts.translationGroupId,
        })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(posts.id))
        .limit(limit);

      if (rows.length === 0) return [];

      const ids = rows.map((row) => row.id);
      const [slugMap, aliasesMap] = await Promise.all([
        resolvedPaths.getPostSlugMap(ids),
        resolvedPaths.getPostAliases(ids),
      ]);

      return rows
        .map((row): SitemapPostEntry | null => {
          const slug = slugMap.get(row.id);
          if (!slug) return null;
          const alias = aliasesMap.get(row.id)?.[0] ?? null;
          return {
            id: row.id,
            slug,
            alias,
            updatedAt: row.updatedAt,
            featuredAt: row.featuredAt,
            language: row.language,
            translationGroupId: row.translationGroupId,
          };
        })
        .filter((entry): entry is SitemapPostEntry => entry !== null);
    },

    async countForSitemap() {
      const conditions = buildFilterConditions({
        status: "published",
        listedForReader: true,
        excludeReplies: true,
      });
      const result = await db
        .select({ count: sql<number>`CAST(count(*) AS INTEGER)`.as("count") })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined);
      return result[0]?.count ?? 0;
    },

    async getSitemapIdAt(offset) {
      if (offset < 0) return null;
      const conditions = buildFilterConditions({
        status: "published",
        listedForReader: true,
        excludeReplies: true,
      });
      const rows = await db
        .select({ id: posts.id })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(asc(posts.id))
        .limit(1)
        .offset(offset);
      return rows[0]?.id ?? null;
    },

    async count(filters = {}) {
      const conditions = buildFilterConditions(filters);

      const result = await db
        .select({ count: sql<number>`CAST(count(*) AS INTEGER)`.as("count") })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined);

      return result[0]?.count ?? 0;
    },

    async aggregateMany(filters, base) {
      if (filters.length === 0) return [];

      const baseConditions = buildFilterConditions(base);
      // The row is its own Thread root here — callers exclude replies — so the
      // activity expression reads the columns in hand. No correlated subquery.
      const activityAt = buildRootActivityExpr({
        lastActivityAt: posts.lastActivityAt,
        publishedAt: posts.publishedAt,
        updatedAt: posts.updatedAt,
      });
      // A `SUM(CASE …)` and a `MAX(CASE …)` per filter, over one pass of the
      // rows the base predicate already narrows to. The aliases are positional
      // and generated here, so nothing a caller supplies reaches the SQL as an
      // identifier.
      const columns = Object.fromEntries(
        filters.flatMap((filter, index) => {
          const conditions = buildFilterConditions({ ...base, ...filter });
          const predicate =
            conditions.length > 0 ? and(...conditions) : sql`1 = 1`;
          return [
            [
              `n${index}`,
              sql<number>`CAST(SUM(CASE WHEN (${predicate}) THEN 1 ELSE 0 END) AS INTEGER)`,
            ],
            [
              `a${index}`,
              sql<
                number | null
              >`MAX(CASE WHEN (${predicate}) THEN ${activityAt} END)`,
            ],
          ];
        }),
      );

      const rows = await db
        .select(columns)
        .from(posts)
        .where(baseConditions.length > 0 ? and(...baseConditions) : undefined);

      const row = rows[0] as Record<string, number | null> | undefined;
      return filters.map((_, index) => {
        const activity = row?.[`a${index}`];
        return {
          count: Number(row?.[`n${index}`] ?? 0),
          recentActivityAt:
            activity === null || activity === undefined
              ? null
              : Number(activity),
        };
      });
    },

    async countUpTo(filters = {}, limit) {
      const normalizedLimit = Math.max(0, Math.trunc(limit));
      if (normalizedLimit === 0) {
        return 0;
      }

      const conditions = buildFilterConditions(filters);
      const rows = await db
        .select({ id: posts.id })
        .from(posts)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .limit(normalizedLimit);

      return rows.length;
    },

    async countByYearMonth(filters, timeZone) {
      const months = await calendarPeriodsOf(filters, "month", timeZone);
      if (!months) return [];

      return db
        .select({
          yearMonth: months.expr.as("year_month"),
          count: sql<number>`CAST(count(*) AS INTEGER)`.as("count"),
        })
        .from(posts)
        .where(months.where)
        .groupBy(months.expr)
        .orderBy(desc(months.expr));
    },

    async create(data, summaryConfig) {
      const id = data.id ?? createEntityId("post");
      const timestamp = now();
      const format = ensurePostFormat(data.format);
      const requestedStatus =
        data.status !== undefined ? ensurePostStatus(data.status) : undefined;
      const requestedVisibility =
        data.visibility !== undefined
          ? ensurePostVisibility(data.visibility)
          : undefined;
      const rating = ensurePostRating(data.rating);
      // Only replies can be quiet — a root has nothing to stay quiet about.
      const isQuietReply = Boolean(data.replyToId) && data.quietReply === true;

      const rawBody = data.bodyMarkdown
        ? markdownToTiptapJson(data.bodyMarkdown)
        : (data.body ?? null);
      const trimmedBody = rawBody ? trimTiptapBody(rawBody) : null;
      const preparedBody = trimmedBody
        ? tryPreparePostBodyHtml(id, trimmedBody)
        : null;
      if (preparedBody && !preparedBody.ok) {
        throw new ValidationError(INVALID_POST_BODY_MESSAGE);
      }
      const body = preparedBody?.ok ? preparedBody.body : trimmedBody;
      const title = data.title?.trim() || null;
      const quoteText = data.quoteText?.trim() || null;
      const url = data.url?.trim() || null;

      assertPostFormatShape({
        format,
        title,
        body,
        url,
        quoteText,
        hasAttachments: data.attachments
          ? data.attachments.length > 0 ||
            (requestedStatus === "draft" && data.attachmentsPending === true)
          : undefined,
      });

      const bodyHtml = preparedBody?.ok
        ? preparedBody.html
        : body
          ? renderPostBodyHtml(id, body)
          : null;
      const bodyText = body
        ? extractBodyText(body, { includeLinkHrefs: true })
        : null;
      const wordCount = countPostWords({ format, title, body, quoteText });

      // Generate summary for titled notes with body content
      let summary: string | null = null;
      if (format === "note" && title && body && summaryConfig) {
        summary = extractSummary(
          body,
          summaryConfig.maxParagraphs,
          summaryConfig.maxChars,
        );
      }

      // Handle thread relationship
      let threadId = id;
      let status: Status = requestedStatus ?? "published";
      let visibility: Visibility | null = requestedVisibility ?? "public";
      // Roots carry the requested language; replies overwrite this with the
      // root's value below so a Thread never mixes languages.
      let language = normalizePostLanguage(data.language);
      let translationGroupId: string | null = null;
      let sourceTranslationPostId: string | null = null;

      // Collapse the two-input (`flag` + `flagAt`) pair the DTO exposes
      // into the single timestamp form the DB column stores. Explicit
      // `*At` wins over the boolean shorthand when both are set.
      const resolvedPinnedAt =
        data.pinnedAt !== undefined
          ? data.pinnedAt
          : data.pinned !== undefined
            ? data.pinned
              ? timestamp
              : null
            : null;
      const resolvedFeaturedAt =
        data.featuredAt !== undefined
          ? data.featuredAt
          : data.featured !== undefined
            ? data.featured
              ? timestamp
              : null
            : null;

      if (data.replyToId) {
        const parent = await this.getById(data.replyToId);
        if (!parent) {
          throw new NotFoundError("Parent post");
        }

        if (resolvedPinnedAt !== null) {
          throw new ConflictError(
            "Cannot pin a thread reply. Pin the root post instead.",
          );
        }

        // Drafts count here: an unpublished reply already owns the tail slot,
        // and a sibling attached to the same parent would fork the chain.
        const tailId = (
          await this.getThreadTailIds([parent.threadId], {
            includeDrafts: true,
          })
        ).get(parent.threadId);
        if (tailId && tailId !== parent.id) {
          const tail = await this.getById(tailId);
          throw new ConflictError(
            tail?.status === "draft"
              ? "This thread ends with an unpublished draft. Finish that draft or discard it, then reply."
              : "This post is no longer the end of the thread. Reply to the latest post instead.",
          );
        }

        threadId = parent.threadId;

        // Replies inherit visibility from the root at read time.
        const root =
          parent.threadId === parent.id
            ? parent
            : await this.getById(parent.threadId);
        // A reply takes the root's status. A draft earlier in the chain does
        // not hold it back: readers never saw that post, so publishing past it
        // reads as continuous, and the draft stays parked until it is dealt
        // with on its own.
        if (root && data.status !== "draft") {
          status = root.status;
        }
        visibility = null;
        // A reply is part of the root's Thread, so it is written in the
        // Thread's language whatever the caller asked for. This is what keeps
        // language filters correct on member-grained queries.
        language = root?.language ?? parent.language ?? null;

        if (
          (data.collectionIds?.length ?? 0) > 0 ||
          (data.collectionEntries?.length ?? 0) > 0
        ) {
          throw new ConflictError(
            "Cannot set Collections while creating a Thread reply. Set them on the Thread root instead.",
          );
        }
      }

      const { primary, languages, reservedPrefixes } =
        await readLanguageSettings(db, siteId, databaseSchema);

      // Nobody named a language, so read one out of the text. Every write path
      // that bypasses compose — the API, the Telegram bot, MCP — lands here, so
      // a multilingual site never accumulates unlabelled posts. An explicit
      // choice is the author's and is left alone; replies already carry the
      // Thread's language.
      if (!data.replyToId && !language) {
        language = suggestPostLanguage({
          text: bodyText ?? title ?? quoteText,
          languages,
          primary,
        });
      }

      // "Add a translation" carries only the source ID until the author
      // submits; the group is minted here so abandoning the composer leaves
      // nothing behind (no draft row, no slug, no single-member group).
      if (data.translationOfId) {
        if (data.replyToId) {
          throw new ValidationError(
            "Translations link whole threads. Add the translation from the thread's first post.",
          );
        }
        const source = await requireTranslatableRoot(data.translationOfId);
        if (!language) {
          throw new ValidationError(
            "Choose a language for this translation before saving it.",
          );
        }
        if (source.language === language) {
          throw new ConflictError(
            "That post is already written in this language. Pick a different language for the translation.",
          );
        }
        if (source.translationGroupId) {
          await assertTranslationLanguageFree(
            source.translationGroupId,
            language,
          );
          translationGroupId = source.translationGroupId;
        } else {
          translationGroupId = createEntityId("translationGroup");
          sourceTranslationPostId = source.id;
        }
      }

      // Featured surfaces only list published posts, so featuring a draft
      // writes a flag that does nothing and shows nowhere. Say so instead.
      if (status === "draft" && resolvedFeaturedAt !== null) {
        throw new ConflictError("Publish this post before featuring it.");
      }

      assertDraftPublishedAt(status, data.publishedAt);
      const publishedAt =
        status === "published" ? (data.publishedAt ?? timestamp) : null;
      const createdAt = data.createdAt ?? timestamp;
      const updatedAt = data.updatedAt ?? createdAt;

      // Resolve slug from slug, path, or title
      let slug: string;
      let aliasPath: string | null = null;

      // Quote `title` stores source attribution (e.g. author name), not a real
      // title — deriving the slug from it would produce URLs like `/basho`
      // that read as "a page about Basho" and collide across every quote from
      // the same source. Fall through to random IDs instead; users who want a
      // readable slug can still set one explicitly.
      const titleForSlug =
        format === "quote" ? undefined : (title ?? undefined);
      // Only a non-primary language earns a readable language suffix: the bare
      // namespace belongs to the primary language, and a suffix shared by two
      // same-language posts distinguishes nothing.
      const languageSuffix =
        language && language !== primary
          ? toLanguagePrefix(language)
          : undefined;

      if (data.path) {
        const normalized = normalizePath(data.path);
        if (isReservedPath(normalized, reservedPrefixes)) {
          throw new ValidationError(
            `Path "${normalized}" is reserved and cannot be used`,
          );
        }
        if (isValidSlug(normalized)) {
          // Path is a valid slug — use it directly
          slug = await generatePostSlug({
            slug: normalized,
            idLength: config.slugIdLength,
            reservedPrefixes,
            isAvailable: isSlugAvailable,
          });
        } else {
          // Path is not a valid slug — slugify it for the slug, keep original as alias
          const slugified = slugify(normalized);
          slug = await generatePostSlug({
            slug: slugified || undefined,
            title: titleForSlug,
            idLength: config.slugIdLength,
            languageSuffix,
            reservedPrefixes,
            isAvailable: isSlugAvailable,
          });
          // Verify the alias path is available before proceeding
          if (!(await resolvedPaths.isPathAvailable(normalized))) {
            throw new ConflictError(`Path "${normalized}" is already in use`);
          }
          aliasPath = normalized;
        }
      } else {
        slug = await generatePostSlug({
          slug: data.slug,
          title: titleForSlug,
          idLength: config.slugIdLength,
          languageSuffix,
          reservedPrefixes,
          isAvailable: isSlugAvailable,
        });
      }

      // Thread collection membership is stored against the root ID. When
      // structured `collectionEntries` are provided (Hugo import path),
      // they win over the bare `collectionIds` slug list and carry
      // `createdAt` / `position` / `pinnedAt` per row. Otherwise fall back to
      // the simple list and derive those fields from sensible defaults.
      const hasCollectionEntries =
        data.collectionEntries !== undefined &&
        data.collectionEntries.length > 0;
      const collectionInsertRows: {
        siteId: string;
        threadId: string;
        collectionId: string;
        createdAt: number;
        position: number;
        pinnedAt: number | null;
      }[] = hasCollectionEntries
        ? (() => {
            const seen = new Set<string>();
            const rows: {
              siteId: string;
              threadId: string;
              collectionId: string;
              createdAt: number;
              position: number;
              pinnedAt: number | null;
            }[] = [];
            let fallbackPosition = 0;
            for (const entry of data.collectionEntries ?? []) {
              if (seen.has(entry.collectionId)) continue;
              seen.add(entry.collectionId);
              rows.push({
                siteId,
                threadId,
                collectionId: entry.collectionId,
                createdAt: entry.createdAt ?? timestamp,
                position: entry.position ?? fallbackPosition,
                pinnedAt: entry.pinnedAt ?? null,
              });
              fallbackPosition++;
            }
            return rows;
          })()
        : [...new Set(data.collectionIds ?? [])].map((collectionId, index) => ({
            siteId,
            threadId,
            collectionId,
            createdAt: timestamp,
            position: index,
            pinnedAt: null,
          }));

      try {
        if (usesBatchWrites) {
          const writeQueries = [];

          // Mint the group on the source Post in the same write as the
          // translation itself, so a failure never leaves a one-member group.
          if (sourceTranslationPostId && translationGroupId) {
            writeQueries.push(
              db
                .update(posts)
                .set({ translationGroupId, updatedAt: timestamp })
                .where(
                  and(
                    eq(posts.siteId, siteId),
                    eq(posts.id, sourceTranslationPostId),
                    isNull(posts.translationGroupId),
                  ),
                ),
            );
          }

          writeQueries.push(
            db.insert(posts).values({
              id,
              siteId,
              format,
              status,
              visibility,
              pinnedAt: resolvedPinnedAt,
              featuredAt: resolvedFeaturedAt,
              title,
              url,
              body,
              bodyHtml,
              bodyHtmlVersion: POST_BODY_HTML_VERSION,
              bodyText,
              wordCount,
              quoteText,
              summary,
              rating,
              replyToId: data.replyToId ?? null,
              threadId,
              language,
              translationGroupId,
              quietReply: isQuietReply,
              publishedAt,
              lastActivityAt: publishedAt ?? updatedAt,
              threadUpdatedAt: publishedAt ?? updatedAt,
              createdAt,
              updatedAt,
            }),
          );

          writeQueries.push(
            db.insert(pathRegistry).values({
              id: createEntityId("path"),
              siteId,
              path: normalizePath(slug),
              kind: "slug",
              postId: id,
              collectionId: null,
              redirectToPath: null,
              redirectType: null,
              createdAt: timestamp,
              updatedAt: timestamp,
            }),
          );

          if (aliasPath) {
            writeQueries.push(
              db.insert(pathRegistry).values({
                id: createEntityId("path"),
                siteId,
                path: normalizePath(aliasPath),
                kind: "alias",
                postId: id,
                collectionId: null,
                redirectToPath: null,
                redirectType: null,
                createdAt: timestamp,
                updatedAt: timestamp,
              }),
            );
          }

          if (collectionInsertRows.length > 0) {
            writeQueries.push(
              data.replyToId
                ? db
                    .insert(threadCollections)
                    .values(collectionInsertRows)
                    .onConflictDoNothing()
                : db.insert(threadCollections).values(collectionInsertRows),
            );
          }

          await db.batch(
            writeQueries as [
              (typeof writeQueries)[number],
              ...(typeof writeQueries)[number][],
            ],
          );
        } else {
          await db.transaction(async (tx) => {
            if (sourceTranslationPostId && translationGroupId) {
              await tx
                .update(posts)
                .set({ translationGroupId, updatedAt: timestamp })
                .where(
                  and(
                    eq(posts.siteId, siteId),
                    eq(posts.id, sourceTranslationPostId),
                    isNull(posts.translationGroupId),
                  ),
                );
            }

            await tx.insert(posts).values({
              id,
              siteId,
              format,
              status,
              visibility,
              pinnedAt: resolvedPinnedAt,
              featuredAt: resolvedFeaturedAt,
              title,
              url,
              body,
              bodyHtml,
              bodyHtmlVersion: POST_BODY_HTML_VERSION,
              bodyText,
              wordCount,
              quoteText,
              summary,
              rating,
              replyToId: data.replyToId ?? null,
              threadId,
              language,
              translationGroupId,
              quietReply: isQuietReply,
              publishedAt,
              lastActivityAt: publishedAt ?? updatedAt,
              threadUpdatedAt: publishedAt ?? updatedAt,
              createdAt,
              updatedAt,
            });

            await tx.insert(pathRegistry).values({
              id: createEntityId("path"),
              siteId,
              path: normalizePath(slug),
              kind: "slug",
              postId: id,
              collectionId: null,
              redirectToPath: null,
              redirectType: null,
              createdAt: timestamp,
              updatedAt: timestamp,
            });

            if (aliasPath) {
              await tx.insert(pathRegistry).values({
                id: createEntityId("path"),
                siteId,
                path: normalizePath(aliasPath),
                kind: "alias",
                postId: id,
                collectionId: null,
                redirectToPath: null,
                redirectType: null,
                createdAt: timestamp,
                updatedAt: timestamp,
              });
            }

            if (collectionInsertRows.length > 0) {
              const insertQuery = tx
                .insert(threadCollections)
                .values(collectionInsertRows);
              if (data.replyToId) {
                await insertQuery.onConflictDoNothing();
              } else {
                await insertQuery;
              }
            }
          });
        }
      } catch (err) {
        if (err instanceof ConflictError) {
          throw new ConflictError(`Slug "${slug}" is already in use`);
        }
        if (
          data.id &&
          isUniqueConstraintError(err) &&
          (await this.getById(data.id))
        ) {
          throw new ConflictError("This post is already saved.");
        }
        if (isUniqueConstraintError(err) && (await pathExists(slug))) {
          throw new ConflictError(`Slug "${slug}" is already in use`);
        }
        throw err;
      }

      const post = await this.getById(id);
      if (!post) {
        throw new ConflictError(`Slug "${slug}" could not be resolved`);
      }

      // A quiet reply still changes the Thread, it just isn't announced —
      // the recalculation reads the persisted quiet_reply flag and keeps
      // lastActivityAt where it was while moving threadUpdatedAt forward.
      if (data.replyToId && status === "published") {
        await recalculateThreadActivity(threadId);
      }

      return post;
    },

    async createWithAttachments(data, attachments, deps, summaryConfig) {
      const attachmentInputs = attachments ?? [];
      const { orderedMediaIds, createdTextMediaIds } =
        await createAttachmentMediaIds(attachmentInputs, deps);

      try {
        const post = await this.create(
          { ...data, attachments: attachmentInputs },
          summaryConfig,
        );

        try {
          if (orderedMediaIds.length > 0) {
            await deps.media.attachToPost(post.id, orderedMediaIds);
          }
          await applyAttachmentAltUpdates(attachmentInputs, deps);

          // Best-effort: the video thumbnail and the site's icon
          await refreshLinkPreview(post, deps.storage);

          return post;
        } catch (error) {
          await deps.media.attachToPost(post.id, []).catch(() => undefined);
          await this.delete(post.id, {
            media: deps.media,
            storage: deps.storage,
          }).catch(() => undefined);
          await cleanupCreatedTextAttachments(createdTextMediaIds, deps);
          throw error;
        }
      } catch (error) {
        await cleanupCreatedTextAttachments(createdTextMediaIds, deps);
        throw error;
      }
    },

    async createThreadWithAttachments(items, deps, summaryConfig) {
      if (items.length < 2) {
        throw new ValidationError("A thread requires at least 2 posts.");
      }

      const extendsExistingThreadQuietly =
        items[0]?.data.replyToId !== undefined &&
        items[0].data.quietReply === true;
      const created: Post[] = [];

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        if (!item) continue;
        const { data, attachments } = item;
        const prevPost = created[i - 1];
        // A reply with no date of its own belongs to the root's moment, not to
        // whenever the request happened to run. Without this, backdating the
        // root leaves its replies stamped today and the thread reads as if it
        // spanned years. Thread order is the root, then `createdAt`/`id` (see
        // `threadOrder`), so sharing one `publishedAt` cannot reorder anything.
        const rootPublishedAt = created[0]?.publishedAt ?? undefined;
        const postData: CreatePost = {
          ...data,
          // The first ID may come from the browser, whose clock is not this
          // one's. The rest follow it, so posts made in the same second still
          // sort in the order they were written.
          id:
            i > 0 && items[0]?.data.id && prevPost
              ? createTypeIdAfter(prevPost.id)
              : data.id,
          // Chain each post as a reply to the previous one (server-side chaining)
          replyToId: i === 0 ? data.replyToId : prevPost?.id,
          // Translation groups and languages are Thread-level: the root carries
          // them and every reply inherits, so later items must not restate them.
          translationOfId: i === 0 ? data.translationOfId : undefined,
          quietReply: extendsExistingThreadQuietly ? true : data.quietReply,
          publishedAt:
            i === 0 ? data.publishedAt : (data.publishedAt ?? rootPublishedAt),
        };

        try {
          const post = await this.createWithAttachments(
            postData,
            attachments,
            deps,
            summaryConfig,
          );
          created.push(post);
        } catch (error) {
          // Roll back the posts created so far, in reverse order. Uploads they
          // reference by ID are detached first rather than deleted with them:
          // the composer keeps those in its local draft, and a retry attaches
          // them again.
          const uploadIds = new Set(
            items.flatMap((entry) => referencedMediaIds(entry.attachments)),
          );
          for (const p of [...created].reverse()) {
            const attached = await deps.media.getByPostId(p.id).catch(() => []);
            await deps.media
              .attachToPost(
                p.id,
                attached
                  .filter((item) => !uploadIds.has(item.id))
                  .map((item) => item.id),
              )
              .catch(() => undefined);
            await this.delete(p.id, {
              media: deps.media,
              storage: deps.storage,
            }).catch(() => undefined);
          }
          throw error;
        }
      }

      return created;
    },

    async update(id, data, summaryConfig) {
      const existing = await this.getById(id);
      if (!existing) return null;

      // Thread-wide, so it cannot ride along on the single-row write below.
      // Runs first: if the language is refused — the Thread's translation group
      // already holds it — nothing else should have been written either.
      if (
        data.language &&
        !existing.replyToId &&
        data.language !== existing.language
      ) {
        await this.setThreadLanguage(id, data.language);
      }

      const timestamp = now();
      const nextFormat =
        data.format !== undefined
          ? ensurePostFormat(data.format)
          : existing.format;
      const nextUrl =
        data.url !== undefined ? data.url?.trim() || null : existing.url;
      const nextQuoteText =
        data.quoteText !== undefined
          ? data.quoteText?.trim() || null
          : existing.quoteText;
      const nextStatus =
        data.status !== undefined
          ? ensurePostStatus(data.status)
          : existing.status;
      const nextVisibility =
        data.visibility !== undefined
          ? ensurePostVisibility(data.visibility)
          : undefined;
      const nextRating =
        data.rating !== undefined ? ensurePostRating(data.rating) : undefined;

      const nextTitle =
        data.title !== undefined ? data.title?.trim() || null : existing.title;
      const effectiveNextVisibility = nextVisibility ?? existing.visibility;
      const wasNavigationPageEligible =
        existing.format === "note" &&
        existing.status === "published" &&
        isListedForReader(existing.visibility) &&
        !isThreadReply(existing) &&
        hasNonEmptyText(existing.title);
      const remainsNavigationPageEligible =
        nextFormat === "note" &&
        nextStatus === "published" &&
        isListedForReader(effectiveNextVisibility) &&
        !isThreadReply(existing) &&
        hasNonEmptyText(nextTitle);

      assertPostFormatShape({
        format: nextFormat,
        title: nextTitle,
        body:
          data.body !== undefined || data.bodyMarkdown !== undefined
            ? data.bodyMarkdown
              ? markdownToTiptapJson(data.bodyMarkdown)
              : (data.body ?? null)
            : existing.body,
        url: nextUrl,
        quoteText: nextQuoteText,
        // During update we can't cheaply resolve final attachment state;
        // existing posts already passed creation validation, so we only
        // guard against clearing all text fields here.
        hasAttachments: data.attachments
          ? data.attachments.length > 0
          : undefined,
      });
      assertDraftPublishedAt(nextStatus, data.publishedAt);

      const updates: Partial<typeof posts.$inferInsert> = {
        updatedAt: timestamp,
      };

      // Handle slug change
      const slugChanged =
        data.slug !== undefined && data.slug !== existing.slug;
      if (slugChanged && data.slug) {
        try {
          await resolvedPaths.updatePostSlug(id, data.slug);
        } catch (err) {
          if (err instanceof ConflictError) {
            throw new ConflictError(`Slug "${data.slug}" is already in use`);
          }
          throw err;
        }
      }

      if (data.format !== undefined) updates.format = nextFormat;
      if (data.title !== undefined) updates.title = nextTitle;
      if (data.url !== undefined) updates.url = nextUrl;
      if (data.quoteText !== undefined) updates.quoteText = nextQuoteText;
      if (data.rating !== undefined) updates.rating = nextRating;
      // Prefer explicit timestamp when provided; fall back to boolean shorthand.
      if (data.pinnedAt !== undefined) {
        updates.pinnedAt = data.pinnedAt;
      } else if (data.pinned !== undefined) {
        updates.pinnedAt = data.pinned ? timestamp : null;
      }
      if (data.featuredAt !== undefined) {
        updates.featuredAt = data.featuredAt;
      } else if (data.featured !== undefined) {
        updates.featuredAt = data.featured ? timestamp : null;
      }
      // Same rule `create` enforces: nothing unpublished can be featured.
      // Only guards turning it on — an existing flag survives a trip back to
      // draft and takes effect again when the post is republished.
      if (nextStatus === "draft" && updates.featuredAt) {
        throw new ConflictError("Publish this post before featuring it.");
      }

      let updatedBody: string | null | undefined;
      if (data.body !== undefined || data.bodyMarkdown !== undefined) {
        const rawBody = data.bodyMarkdown
          ? markdownToTiptapJson(data.bodyMarkdown)
          : (data.body ?? null);
        const normalizedBody = rawBody ? trimTiptapBody(rawBody) : null;
        const preparedBody = normalizedBody
          ? tryPreparePostBodyHtml(existing.id, normalizedBody)
          : null;
        if (preparedBody && !preparedBody.ok) {
          throw new ValidationError(INVALID_POST_BODY_MESSAGE);
        }
        updatedBody = preparedBody?.ok ? preparedBody.body : normalizedBody;
        updates.body = updatedBody;
        updates.bodyHtml = preparedBody?.ok
          ? preparedBody.html
          : updatedBody
            ? renderPostBodyHtml(existing.id, updatedBody)
            : null;
        updates.bodyHtmlVersion = POST_BODY_HTML_VERSION;
        updates.bodyText = updatedBody
          ? extractBodyText(updatedBody, { includeLinkHrefs: true })
          : null;
      }

      // Recompute summary when body, title, or format change
      if (summaryConfig) {
        const format = nextFormat;
        const title = nextTitle;
        const body = updatedBody !== undefined ? updatedBody : existing.body;
        if (format === "note" && title && body) {
          updates.summary = extractSummary(
            body,
            summaryConfig.maxParagraphs,
            summaryConfig.maxChars,
          );
        } else {
          updates.summary = null;
        }
      }

      updates.wordCount = countPostWords({
        format: nextFormat,
        title: nextTitle,
        body: updatedBody !== undefined ? updatedBody : existing.body,
        quoteText: nextQuoteText,
      });

      // Thread replies inherit visibility/pinned from root — reject direct changes
      if (isThreadReply(existing)) {
        if (data.visibility !== undefined) {
          throw new ConflictError(
            "Cannot change visibility of a thread reply. Update the root post instead.",
          );
        }
        if (
          (data.pinnedAt !== undefined && data.pinnedAt !== null) ||
          data.pinned === true
        ) {
          throw new ConflictError(
            "Cannot pin a thread reply. Pin the root post instead.",
          );
        }
      }

      // Handle status/visibility change - cascade to thread if this is root
      const statusChanged =
        data.status !== undefined && data.status !== existing.status;
      const visibilityChanged =
        nextVisibility !== undefined && nextVisibility !== existing.visibility;
      const publishedAtChanged = data.publishedAt !== undefined;
      const nextPublishedAt =
        nextStatus === "draft"
          ? null
          : publishedAtChanged
            ? (data.publishedAt ?? timestamp)
            : existing.status === "draft"
              ? timestamp
              : (existing.publishedAt ?? timestamp);

      if (statusChanged) updates.status = nextStatus;
      if (visibilityChanged && !isThreadReply(existing)) {
        updates.visibility = nextVisibility;
      }
      if (statusChanged || publishedAtChanged || existing.status === "draft") {
        updates.publishedAt = nextPublishedAt;
        updates.lastActivityAt = nextPublishedAt ?? timestamp;
      }

      // Build all write queries for atomic execution via D1 batch
      const needsCascade = statusChanged && !isThreadReply(existing);
      const needsReplyVisibilityCleanup =
        !isThreadReply(existing) && (statusChanged || visibilityChanged);
      const needsCollectionSync =
        data.collectionIds !== undefined ||
        data.collectionEntries !== undefined;
      const needsThreadActivityRecalc =
        statusChanged || publishedAtChanged || existing.status === "draft";
      const needsPageNavDelete =
        wasNavigationPageEligible && !remainsNavigationPageEligible;
      const needsPageNavUrlUpdate =
        wasNavigationPageEligible &&
        remainsNavigationPageEligible &&
        slugChanged &&
        Boolean(data.slug);
      const hasExtraWrites =
        needsCascade ||
        needsReplyVisibilityCleanup ||
        needsCollectionSync ||
        needsPageNavDelete ||
        needsPageNavUrlUpdate;

      if (!hasExtraWrites) {
        // Simple case: only the post update
        const result = await db
          .update(posts)
          .set(updates)
          .where(and(eq(posts.siteId, siteId), eq(posts.id, id)))
          .returning();
        if (needsThreadActivityRecalc) {
          await recalculateThreadActivity(existing.threadId);
        }
        // A row from RETURNING has no slug or Thread visibility with it, so
        // the post is read back whole.
        return result[0] ? this.getById(id) : null;
      }

      // Complex case: cascade + update + Thread collection sync atomically.
      // Retained entries keep their collected/pinned timestamps when a normal
      // collectionIds update only changes selection or ordering.
      const existingThreadCollections = needsCollectionSync
        ? await getThreadCollectionEntries(existing.threadId)
        : new Map<string, { createdAt: number; pinnedAt: number | null }>();
      const collectionTimestamp = now();
      const nextThreadCollectionRows = (() => {
        if (!needsCollectionSync) return [];

        if (data.collectionEntries !== undefined) {
          const seen = new Set<string>();
          return data.collectionEntries.flatMap((entry, index) => {
            if (seen.has(entry.collectionId)) return [];
            seen.add(entry.collectionId);
            const existingEntry = existingThreadCollections.get(
              entry.collectionId,
            );
            return [
              {
                siteId,
                threadId: existing.threadId,
                collectionId: entry.collectionId,
                createdAt:
                  entry.createdAt ??
                  existingEntry?.createdAt ??
                  collectionTimestamp,
                position: entry.position ?? index,
                pinnedAt:
                  entry.pinnedAt !== undefined
                    ? entry.pinnedAt
                    : (existingEntry?.pinnedAt ?? null),
              },
            ];
          });
        }

        return [...new Set(data.collectionIds ?? [])].map(
          (collectionId, index) => {
            const existingEntry = existingThreadCollections.get(collectionId);
            return {
              siteId,
              threadId: existing.threadId,
              collectionId,
              createdAt: existingEntry?.createdAt ?? collectionTimestamp,
              position: index,
              pinnedAt: existingEntry?.pinnedAt ?? null,
            };
          },
        );
      })();
      let updateResult: (typeof posts.$inferSelect)[] | undefined;

      if (usesBatchWrites) {
        const writeQueries = [];

        if (needsCascade) {
          writeQueries.push(
            db
              .update(posts)
              .set({
                status: nextStatus,
                publishedAt:
                  nextStatus === "published" ? nextPublishedAt : null,
                lastActivityAt:
                  nextStatus === "published"
                    ? (nextPublishedAt ?? timestamp)
                    : timestamp,
                updatedAt: timestamp,
              })
              .where(
                and(
                  eq(posts.siteId, siteId),
                  eq(posts.threadId, id),
                  isNotNull(posts.replyToId),
                ),
              ),
          );
        }

        if (needsReplyVisibilityCleanup) {
          writeQueries.push(
            db
              .update(posts)
              .set({ visibility: null, updatedAt: timestamp })
              .where(
                and(
                  eq(posts.siteId, siteId),
                  eq(posts.threadId, id),
                  isNotNull(posts.replyToId),
                ),
              ),
          );
        }

        const updateIdx = writeQueries.length;
        writeQueries.push(
          db
            .update(posts)
            .set(updates)
            .where(and(eq(posts.siteId, siteId), eq(posts.id, id)))
            .returning(),
        );

        if (needsPageNavDelete) {
          writeQueries.push(
            db
              .delete(navItems)
              .where(and(eq(navItems.siteId, siteId), eq(navItems.postId, id))),
          );
        } else if (needsPageNavUrlUpdate && data.slug) {
          writeQueries.push(
            db
              .update(navItems)
              .set({
                url: `/${normalizePath(data.slug)}`,
                updatedAt: timestamp,
              })
              .where(and(eq(navItems.siteId, siteId), eq(navItems.postId, id))),
          );
        }

        if (needsCollectionSync) {
          // Delete all and re-insert the one shared Thread membership set.
          writeQueries.push(
            db
              .delete(threadCollections)
              .where(
                and(
                  eq(threadCollections.siteId, siteId),
                  eq(threadCollections.threadId, existing.threadId),
                ),
              ),
          );

          if (nextThreadCollectionRows.length > 0) {
            writeQueries.push(
              db.insert(threadCollections).values(nextThreadCollectionRows),
            );
          }
        }

        const results = await db.batch(
          writeQueries as [
            (typeof writeQueries)[number],
            ...(typeof writeQueries)[number][],
          ],
        );
        updateResult = results[updateIdx] as
          (typeof posts.$inferSelect)[] | undefined;
      } else {
        await db.transaction(async (tx) => {
          if (needsCascade) {
            await tx
              .update(posts)
              .set({
                status: nextStatus,
                publishedAt:
                  nextStatus === "published" ? nextPublishedAt : null,
                lastActivityAt:
                  nextStatus === "published"
                    ? (nextPublishedAt ?? timestamp)
                    : timestamp,
                updatedAt: timestamp,
              })
              .where(
                and(
                  eq(posts.siteId, siteId),
                  eq(posts.threadId, id),
                  isNotNull(posts.replyToId),
                ),
              );
          }

          if (needsReplyVisibilityCleanup) {
            await tx
              .update(posts)
              .set({ visibility: null, updatedAt: timestamp })
              .where(
                and(
                  eq(posts.siteId, siteId),
                  eq(posts.threadId, id),
                  isNotNull(posts.replyToId),
                ),
              );
          }

          updateResult = await tx
            .update(posts)
            .set(updates)
            .where(and(eq(posts.siteId, siteId), eq(posts.id, id)))
            .returning();

          if (needsPageNavDelete) {
            await tx
              .delete(navItems)
              .where(and(eq(navItems.siteId, siteId), eq(navItems.postId, id)));
          } else if (needsPageNavUrlUpdate && data.slug) {
            await tx
              .update(navItems)
              .set({
                url: `/${normalizePath(data.slug)}`,
                updatedAt: timestamp,
              })
              .where(and(eq(navItems.siteId, siteId), eq(navItems.postId, id)));
          }

          if (needsCollectionSync) {
            // Delete all and re-insert the one shared Thread membership set.
            await tx
              .delete(threadCollections)
              .where(
                and(
                  eq(threadCollections.siteId, siteId),
                  eq(threadCollections.threadId, existing.threadId),
                ),
              );

            if (nextThreadCollectionRows.length > 0) {
              await tx
                .insert(threadCollections)
                .values(nextThreadCollectionRows);
            }
          }
        });
      }

      if (needsThreadActivityRecalc) {
        await recalculateThreadActivity(existing.threadId);
      }
      return updateResult?.[0] ? this.getById(id) : null;
    },

    async updateWithAttachments(id, data, attachments, deps, summaryConfig) {
      if (attachments === undefined) {
        const existing = await this.getById(id);
        const post = await this.update(id, data, summaryConfig);
        if (post && existing) {
          const urlChanged =
            data.url !== undefined && data.url !== existing.url;
          const formatChanged =
            data.format !== undefined && data.format !== existing.format;
          if (urlChanged || formatChanged) {
            await refreshLinkPreview(
              {
                ...post,
                previewImageKey: existing.previewImageKey,
                previewIconKey: existing.previewIconKey,
              },
              deps.storage,
            );
          }
        }
        return post;
      }

      const existingPost = await this.getById(id);
      if (!existingPost) return null;

      const existingCollectionIds = await getCollectionIdsForThread(
        existingPost.threadId,
      );
      const rollbackData = buildRollbackUpdate(
        existingPost,
        existingCollectionIds,
      );
      const existingAttachments = await deps.media.getByPostId(id);
      const previousMediaIds = existingAttachments.map(
        (attachment) => attachment.id,
      );
      const previousAltMap = new Map(
        existingAttachments.map((attachment) => [
          attachment.id,
          attachment.alt ?? "",
        ]),
      );
      const { orderedMediaIds, createdTextMediaIds } =
        await createAttachmentMediaIds(attachments, deps, id);
      const post = await this.update(id, data, summaryConfig);

      if (!post) {
        await cleanupCreatedTextAttachments(createdTextMediaIds, deps);
        return null;
      }

      let replacedAttachments = false;

      try {
        await deps.media.attachToPost(post.id, orderedMediaIds);
        replacedAttachments = true;
        await applyAttachmentAltUpdates(attachments, deps);

        const nextAttachmentIds = new Set(orderedMediaIds);
        const removedAttachmentIds = existingAttachments
          .filter((attachment) => !nextAttachmentIds.has(attachment.id))
          .map((attachment) => attachment.id);
        await deps.media
          .deleteByIds(removedAttachmentIds, deps.storage)
          .catch(() => undefined);

        // Best-effort: update link preview when URL changes
        const urlChanged =
          data.url !== undefined && data.url !== existingPost.url;
        const formatChanged =
          data.format !== undefined && data.format !== existingPost.format;
        if (urlChanged || formatChanged) {
          await refreshLinkPreview(
            {
              ...post,
              previewImageKey: existingPost.previewImageKey,
              previewIconKey: existingPost.previewIconKey,
            },
            deps.storage,
          );
        }

        return post;
      } catch (error) {
        if (replacedAttachments) {
          await deps.media
            .attachToPost(post.id, previousMediaIds)
            .catch(() => undefined);
          await Promise.all(
            existingAttachments.map((attachment) =>
              deps.media.updateAlt(
                attachment.id,
                previousAltMap.get(attachment.id) ?? "",
              ),
            ),
          ).catch(() => undefined);
        }
        await this.update(id, rollbackData, summaryConfig).catch(
          () => undefined,
        );
        await cleanupCreatedTextAttachments(createdTextMediaIds, deps);
        throw error;
      }
    },

    async delete(id, deps) {
      const existing = await this.getById(id);
      if (!existing) return false;

      const isRoot = !isThreadReply(existing);
      const affectedPosts: Post[] = isRoot
        ? await this.getThread(id)
        : [existing];

      // Clean up media and preview images
      if (deps?.media) {
        const mediaMap = await deps.media.getByPostIds(
          affectedPosts.map((p) => p.id),
        );
        const allMedia = [...mediaMap.values()].flat();
        if (allMedia.length > 0) {
          await deps.media.deleteByIds(
            allMedia.map((m) => m.id),
            deps.storage,
          );
        }

        for (const p of affectedPosts) {
          await deletePreviewFiles(
            [p.previewImageKey, p.previewIconKey],
            deps.storage,
          );
        }
      }

      if (isRoot) {
        // Delete the entire thread atomically. SQLite/D1's self-referential
        // FK on thread_id triggers a violation when the root is removed (its
        // own thread_id points to itself), so wrap the cascade in a
        // transaction with PRAGMA defer_foreign_keys to push the FK check to
        // commit time, by which point every referencing row is gone too.
        if (databaseDialect === "pg") {
          await db.transaction(async (tx) => {
            await tx
              .delete(posts)
              .where(and(eq(posts.siteId, siteId), eq(posts.threadId, id)));
          });
        } else {
          await db.batch([
            db.run(sql`PRAGMA defer_foreign_keys = ON`),
            db
              .delete(posts)
              .where(and(eq(posts.siteId, siteId), eq(posts.threadId, id))),
          ]);
        }
      } else {
        // Re-parent any direct children of this reply onto its own parent so
        // the thread chain stays connected after the reply is removed.
        await db
          .update(posts)
          .set({ replyToId: existing.replyToId })
          .where(and(eq(posts.siteId, siteId), eq(posts.replyToId, id)));
        await db
          .delete(posts)
          .where(and(eq(posts.siteId, siteId), eq(posts.id, id)));
        await recalculateThreadActivity(existing.threadId);
      }

      return true;
    },

    async replaceThreadDraft(id, items, deps, summaryConfig) {
      const existing = await this.getById(id);
      if (existing && existing.status !== "draft") {
        throw new ConflictError("This thread is already published.");
      }
      const thread = existing ? await this.getThread(existing.threadId) : [];
      // A draft that continues a published Thread is replaced from its first
      // post on: the drafts chained after it are the rest of the same version.
      const oldPosts = existing && isThreadReply(existing) ? [] : thread;
      if (existing && isThreadReply(existing)) {
        let next: Post | undefined = existing;
        while (next) {
          const current: Post = next;
          oldPosts.push(current);
          next = thread.find(
            (post) => post.replyToId === current.id && post.status === "draft",
          );
        }
      }
      const oldMedia = [
        ...(
          await deps.media.getByPostIds(oldPosts.map((post) => post.id))
        ).values(),
      ].flat();
      for (const post of oldPosts) {
        await deps.media.detachFromPost(post.id);
      }
      // Deleting a root takes its whole Thread along.
      const toDelete =
        existing && isThreadReply(existing)
          ? [...oldPosts].reverse()
          : oldPosts.slice(0, 1);
      for (const post of toDelete) {
        await this.delete(post.id, {
          media: deps.media,
          storage: deps.storage,
        });
      }

      const created = await this.createThreadWithAttachments(
        items,
        deps,
        summaryConfig,
      );

      const kept = new Set(
        items.flatMap((item) => referencedMediaIds(item.attachments)),
      );
      await deps.media
        .deleteByIds(
          oldMedia.filter((item) => !kept.has(item.id)).map((item) => item.id),
          deps.storage,
        )
        .catch(() => undefined);
      return created;
    },

    async getThread(rootId) {
      const rows = await db
        .select(hydratedPostColumns)
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.threadId, rootId)))
        .orderBy(...threadOrder());

      return hydratePosts(rows);
    },

    async listThreadPostsPage(threadId, options, { cursor, limit }) {
      const keys = threadSortKeys();
      const conditions: SQL[] = [
        eq(posts.siteId, siteId),
        eq(posts.threadId, threadId),
        eq(posts.status, options.status ?? "published"),
      ];

      if (cursor) {
        const values = decodePostListCursor(cursor, {
          mode: THREAD_POSTS_SORT_MODE,
          kinds: keys.map((key) => key.kind),
        });
        conditions.push(buildListKeysetCondition(keys, values));
      }

      const rows = await db
        .select({ post: hydratedPostColumns, sortKey: listSortKeyFields(keys) })
        .from(posts)
        .where(and(...conditions))
        .orderBy(...listOrderBy(keys))
        .limit(limit + 1);

      const pageRows = rows.slice(0, limit);
      const lastRow = pageRows[pageRows.length - 1];
      return {
        posts: hydratePosts(pageRows.map((row) => row.post)),
        nextCursor:
          rows.length > limit && lastRow
            ? encodePostListCursor(
                THREAD_POSTS_SORT_MODE,
                readListSortKeyValues(keys, lastRow.sortKey),
              )
            : null,
      };
    },

    async countThreadPosts(threadIds) {
      const counts = new Map<string, number>();
      if (threadIds.length === 0) return counts;

      const rows = await batchQueryRows([...new Set(threadIds)], (chunk) =>
        db
          .select({
            threadId: posts.threadId,
            count: sql<number>`CAST(count(*) AS INTEGER)`.as("count"),
          })
          .from(posts)
          .where(
            and(
              eq(posts.siteId, siteId),
              inArray(posts.threadId, chunk),
              eq(posts.status, "published"),
            ),
          )
          .groupBy(posts.threadId),
      );

      for (const row of rows) {
        counts.set(row.threadId, row.count);
      }
      return counts;
    },

    async getThreadPosition(postId) {
      const targetRows = await db
        .select({ replyToId: posts.replyToId, threadId: posts.threadId })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.id, postId)))
        .limit(1);

      const target = targetRows[0];
      if (!target) return 0;
      if (!target.replyToId) return 1;

      // One read for the whole Thread, then walk up in memory: a chain of N
      // Posts would otherwise be N round trips.
      const threadRows = await db
        .select({ id: posts.id, replyToId: posts.replyToId })
        .from(posts)
        .where(
          and(eq(posts.siteId, siteId), eq(posts.threadId, target.threadId)),
        );

      const parentOf = new Map(
        threadRows.map((row) => [row.id, row.replyToId] as const),
      );

      let position = 1;
      let cursor: string | null = target.replyToId;
      // A cycle is impossible per the schema's CHECK constraints, but walking a
      // parent chain unguarded turns a bad row into a hung request.
      const visited = new Set<string>([postId]);
      while (cursor && !visited.has(cursor)) {
        visited.add(cursor);
        position += 1;
        cursor = parentOf.get(cursor) ?? null;
      }

      return position;
    },

    async updateThreadStatusAndVisibility(rootId, status, visibility) {
      const nextStatus = ensurePostStatus(status);
      const nextVisibility = ensurePostVisibility(visibility);
      const timestamp = now();
      if (usesBatchWrites) {
        await db.batch([
          db
            .update(posts)
            .set({
              status: nextStatus,
              visibility: nextVisibility,
              publishedAt: nextStatus === "published" ? timestamp : null,
              lastActivityAt: timestamp,
              updatedAt: timestamp,
            })
            .where(and(eq(posts.siteId, siteId), eq(posts.id, rootId))),
          db
            .update(posts)
            .set({
              status: nextStatus,
              visibility: null,
              publishedAt: nextStatus === "published" ? timestamp : null,
              lastActivityAt: timestamp,
              updatedAt: timestamp,
            })
            .where(
              and(
                eq(posts.siteId, siteId),
                eq(posts.threadId, rootId),
                isNotNull(posts.replyToId),
              ),
            ),
        ]);
      } else {
        await db.transaction(async (tx) => {
          await tx
            .update(posts)
            .set({
              status: nextStatus,
              visibility: nextVisibility,
              publishedAt: nextStatus === "published" ? timestamp : null,
              lastActivityAt: timestamp,
              updatedAt: timestamp,
            })
            .where(and(eq(posts.siteId, siteId), eq(posts.id, rootId)));

          await tx
            .update(posts)
            .set({
              status: nextStatus,
              visibility: null,
              publishedAt: nextStatus === "published" ? timestamp : null,
              lastActivityAt: timestamp,
              updatedAt: timestamp,
            })
            .where(
              and(
                eq(posts.siteId, siteId),
                eq(posts.threadId, rootId),
                isNotNull(posts.replyToId),
              ),
            );
        });
      }
      await recalculateThreadActivity(rootId);
    },

    async setThreadLanguage(postId, language) {
      const normalized = normalizePostLanguage(language);
      if (!normalized) {
        throw new ValidationError("Choose a language for this post.");
      }

      // A language the site does not publish has no view, no feed and no
      // switcher entry, so the post would simply vanish. Only checked once the
      // site actually has a language set to belong to.
      const { languages } = await readLanguageSettings(
        db,
        siteId,
        databaseSchema,
      );
      if (
        languages.length > 0 &&
        !languages.some(
          (tag) => toLanguagePrefix(tag) === toLanguagePrefix(normalized),
        )
      ) {
        throw new ValidationError(
          "This site does not publish that language. Add it in Settings → Language first.",
        );
      }

      const rows = await db
        .select({
          threadId: posts.threadId,
          id: posts.id,
          translationGroupId: posts.translationGroupId,
        })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.id, postId)))
        .limit(1);
      const row = rows[0];
      if (!row) {
        throw new NotFoundError("Post");
      }

      // The group lives on the root, so a reply's Thread has to be resolved
      // before the translation-group check can run.
      const rootRows =
        row.id === row.threadId
          ? [row]
          : await db
              .select({
                threadId: posts.threadId,
                id: posts.id,
                translationGroupId: posts.translationGroupId,
              })
              .from(posts)
              .where(and(eq(posts.siteId, siteId), eq(posts.id, row.threadId)))
              .limit(1);
      const root = rootRows[0];
      if (root?.translationGroupId) {
        await assertTranslationLanguageFree(
          root.translationGroupId,
          normalized,
          root.id,
        );
      }

      const timestamp = now();
      await db
        .update(posts)
        .set({ language: normalized, updatedAt: timestamp })
        .where(and(eq(posts.siteId, siteId), eq(posts.threadId, row.threadId)));
    },

    async materializeMissingLanguage(language) {
      const normalized = normalizePostLanguage(language);
      if (!normalized) {
        throw new ValidationError("Choose a primary language for this site.");
      }

      // Counted before the write rather than read back from it: the three
      // supported drivers report affected rows differently, and the caller only
      // needs the number for its confirmation copy.
      const pending = await this.countMissingLanguage();
      if (pending === 0) return 0;

      await db
        .update(posts)
        .set({ language: normalized })
        .where(and(eq(posts.siteId, siteId), isNull(posts.language)));
      return pending;
    },

    async countMissingLanguage() {
      const rows = await db
        .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), isNull(posts.language)));
      return Number(rows[0]?.count ?? 0);
    },

    async countByLanguage(language) {
      const normalized = normalizePostLanguage(language);
      if (!normalized) return 0;

      const rows = await db
        .select({ count: sql<number>`CAST(count(*) AS INTEGER)` })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), eq(posts.language, normalized)));
      return Number(rows[0]?.count ?? 0);
    },

    async listLanguagesInUse() {
      const rows = await db
        .select({
          language: posts.language,
          count: sql<number>`CAST(count(*) AS INTEGER)`,
        })
        .from(posts)
        .where(and(eq(posts.siteId, siteId), isNotNull(posts.language)))
        .groupBy(posts.language);
      return rows
        .filter((row): row is { language: string; count: number } =>
          Boolean(row.language),
        )
        .map((row) => ({ language: row.language, count: Number(row.count) }));
    },

    async listTranslations(postId, reader) {
      const map = await this.getTranslationsMap([postId], reader);
      return map.get(postId) ?? [];
    },

    async listTranslationCandidates(postId, options) {
      const term = options.query.trim();
      if (!term) return [];
      const limit = options.limit ?? 8;

      const source = await this.getById(postId);
      if (!source) return [];
      const root =
        source.replyToId === null
          ? source
          : await this.getById(source.threadId);
      if (!root?.language) return [];

      // Languages this Thread's group already speaks for, its own included.
      const taken = new Set([root.language]);
      if (root.translationGroupId) {
        for (const sibling of await this.listTranslations(root.id)) {
          if (sibling.language) taken.add(sibling.language);
        }
      }

      // Escaped with an explicit ESCAPE clause: the two dialects disagree on
      // the default escape character (see `paths.findPathsUnderSegment`).
      const like = `%${term.replace(/[\\%_]/g, "\\$&")}%`;
      const conditions: SQL[] = [
        eq(posts.siteId, siteId),
        eq(posts.status, "published"),
        // Thread roots only: a translation links whole Threads.
        sql`${posts.id} = ${posts.threadId}`,
        sql`${posts.id} != ${root.id}`,
        isNotNull(posts.language),
        notInArray(posts.language, [...taken]),
        sql`(${posts.title} LIKE ${like} ESCAPE '\\' OR ${posts.bodyText} LIKE ${like} ESCAPE '\\')`,
      ];

      if (root.translationGroupId) {
        // Both sides having a group would ask for a merge, which is refused.
        conditions.push(isNull(posts.translationGroupId));
      } else {
        // The candidate may carry a group, as long as joining it would not put
        // two Posts of this language in it.
        conditions.push(
          sql`(${posts.translationGroupId} IS NULL OR NOT EXISTS (
            SELECT 1
            FROM post AS group_member
            WHERE group_member.site_id = ${siteId}
              AND group_member.translation_group_id = "post"."translation_group_id"
              AND group_member.language = ${root.language}
          ))`,
        );
      }

      const rows = await db
        .select(hydratedPostColumns)
        .from(posts)
        .where(and(...conditions))
        .orderBy(desc(posts.publishedAt))
        .limit(limit);

      return hydratePosts(rows);
    },

    async resolveTranslationCandidate(postId, path) {
      const source = await this.getById(postId);
      if (!source) return { status: "not_found" };
      const root =
        source.replyToId === null
          ? source
          : await this.getById(source.threadId);
      if (!root?.language) return { status: "not_found" };

      const target = await resolvedPaths.resolveTarget(path);
      if (!target) return { status: "not_found" };
      if (target.targetType !== "post" || !target.postId) {
        return { status: "not_a_post" };
      }

      const found = await this.getById(target.postId);
      if (!found) return { status: "not_found" };
      // Translations link whole Threads, so an address that lands on a reply
      // is taken as naming the Thread it belongs to.
      const candidate =
        found.replyToId === null ? found : await this.getById(found.threadId);
      if (!candidate) return { status: "not_found" };

      if (candidate.id === root.id) return { status: "same_thread" };
      if (candidate.status !== "published") return { status: "unpublished" };
      if (!candidate.language) return { status: "no_language" };
      if (candidate.language === root.language) {
        return { status: "same_language" };
      }

      const siblings = root.translationGroupId
        ? await this.listTranslations(root.id)
        : [];
      if (siblings.some((post) => post.language === candidate.language)) {
        return { status: "language_taken", language: candidate.language };
      }

      if (candidate.translationGroupId) {
        // `linkTranslation` refuses to merge two groups, and refuses to join
        // one that already speaks for this Thread's language.
        if (root.translationGroupId) return { status: "group_conflict" };

        const theirGroup = await this.listTranslations(candidate.id);
        if (theirGroup.some((post) => post.language === root.language)) {
          return { status: "group_language_taken", language: root.language };
        }
      }

      return { status: "ok", post: candidate };
    },

    async getTranslationsMap(postIds, reader) {
      const result = new Map<string, Post[]>();
      const uniqueIds = [...new Set(postIds)].filter(Boolean);
      if (uniqueIds.length === 0) return result;

      // The members query finds the seeds' groups itself, through a
      // subquery, so it does not wait for the seeds to come back: both reads
      // go out together. The seeds are still read on their own, because the
      // reader's view may leave a seed out of the members, and its group is
      // what names its siblings. A sitemap shard asks about hundreds of
      // posts, past what one D1 statement may bind, hence the chunks.
      const seedConditions = (chunk: string[]) =>
        and(
          eq(posts.siteId, siteId),
          inArray(posts.id, chunk),
          isNotNull(posts.translationGroupId),
        );
      const [seedRows, memberRows] = await Promise.all([
        batchQueryRows(uniqueIds, (chunk) =>
          db
            .select({
              id: posts.id,
              translationGroupId: posts.translationGroupId,
            })
            .from(posts)
            .where(seedConditions(chunk)),
        ),
        batchQueryRows(uniqueIds, (chunk) =>
          db
            .select(hydratedPostColumns)
            .from(posts)
            .where(
              and(
                eq(posts.siteId, siteId),
                inArray(
                  posts.translationGroupId,
                  db
                    .select({ groupId: posts.translationGroupId })
                    .from(posts)
                    .where(seedConditions(chunk)),
                ),
                ...(reader
                  ? buildReaderVisibilityConditions(posts, siteId, reader)
                  : []),
              ),
            ),
        ),
      ]);
      if (seedRows.length === 0) return result;

      // Seeds of one group in two chunks bring its members back twice.
      const members = [
        ...new Map(
          hydratePosts(memberRows).map((member) => [member.id, member]),
        ).values(),
      ];
      const byGroup = new Map<string, Post[]>();
      for (const member of members) {
        const groupId = member.translationGroupId;
        if (!groupId) continue;
        const bucket = byGroup.get(groupId);
        if (bucket) bucket.push(member);
        else byGroup.set(groupId, [member]);
      }

      for (const seed of seedRows) {
        const groupId = seed.translationGroupId;
        if (!groupId) continue;
        const siblings = (byGroup.get(groupId) ?? []).filter(
          (member) => member.id !== seed.id,
        );
        if (siblings.length > 0) result.set(seed.id, siblings);
      }
      return result;
    },

    async linkTranslation(postId, otherPostId) {
      if (postId === otherPostId) {
        throw new ValidationError("Pick a different post to link.");
      }

      const [post, other] = await Promise.all([
        requireTranslatableRoot(postId),
        requireTranslatableRoot(otherPostId),
      ]);

      if (!post.language || !other.language) {
        throw new ValidationError(
          "Both posts need a language before they can be linked as translations.",
        );
      }
      if (post.language === other.language) {
        throw new ConflictError(
          "These two posts are written in the same language. Translations need different languages.",
        );
      }
      if (post.translationGroupId && other.translationGroupId) {
        if (post.translationGroupId === other.translationGroupId) return;
        throw new ConflictError(
          "Both posts already belong to translation groups. Unlink one of them first.",
        );
      }

      const timestamp = now();
      if (post.translationGroupId ?? other.translationGroupId) {
        const groupId = (post.translationGroupId ??
          other.translationGroupId) as string;
        const joiningId = post.translationGroupId ? other.id : post.id;
        const joiningLanguage = post.translationGroupId
          ? other.language
          : post.language;
        await assertTranslationLanguageFree(groupId, joiningLanguage);
        await db
          .update(posts)
          .set({ translationGroupId: groupId, updatedAt: timestamp })
          .where(and(eq(posts.siteId, siteId), eq(posts.id, joiningId)));
        return;
      }

      const groupId = createEntityId("translationGroup");
      const setGroup = (targetId: string) =>
        db
          .update(posts)
          .set({ translationGroupId: groupId, updatedAt: timestamp })
          .where(and(eq(posts.siteId, siteId), eq(posts.id, targetId)));

      if (usesBatchWrites) {
        await db.batch([setGroup(post.id), setGroup(other.id)]);
      } else {
        await db.transaction(async (tx) => {
          await tx
            .update(posts)
            .set({ translationGroupId: groupId, updatedAt: timestamp })
            .where(and(eq(posts.siteId, siteId), eq(posts.id, post.id)));
          await tx
            .update(posts)
            .set({ translationGroupId: groupId, updatedAt: timestamp })
            .where(and(eq(posts.siteId, siteId), eq(posts.id, other.id)));
        });
      }
    },

    async unlinkTranslation(postId) {
      const post = await requireTranslatableRoot(postId);
      const groupId = post.translationGroupId;
      if (!groupId) return;

      const timestamp = now();
      await db
        .update(posts)
        .set({ translationGroupId: null, updatedAt: timestamp })
        .where(and(eq(posts.siteId, siteId), eq(posts.id, post.id)));

      // A group of one is indistinguishable from no group and would linger as
      // a dangling key, so collapse it as soon as the second-to-last member
      // leaves.
      const remaining = await db
        .select({ id: posts.id })
        .from(posts)
        .where(
          and(eq(posts.siteId, siteId), eq(posts.translationGroupId, groupId)),
        )
        .limit(2);
      const lastMember = remaining.length === 1 ? remaining[0] : undefined;
      if (lastMember) {
        await db
          .update(posts)
          .set({ translationGroupId: null, updatedAt: timestamp })
          .where(and(eq(posts.siteId, siteId), eq(posts.id, lastMember.id)));
      }
    },

    async getReplyCounts(postIds) {
      if (postIds.length === 0) return new Map();

      const rows = await db
        .select({
          threadId: posts.threadId,
          count: sql<number>`CAST(count(*) AS INTEGER)`.as("count"),
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            inArray(posts.threadId, postIds),
            eq(posts.status, "published"),
            isNotNull(posts.replyToId),
          ),
        )
        .groupBy(posts.threadId);

      const counts = new Map<string, number>();
      for (const row of rows) {
        counts.set(row.threadId, row.count);
      }
      return counts;
    },

    async getThreadPreviews(rootIds, previewCount = 3) {
      if (rootIds.length === 0) return new Map();

      const rankedReplies = db
        .select({
          id: posts.id,
          threadId: posts.threadId,
          previewRank: sql<number>`CAST(ROW_NUMBER() OVER (
            PARTITION BY ${posts.threadId}
            ORDER BY ${sql.join(threadOrder(), sql`, `)}
          ) AS INTEGER)`.as("preview_rank"),
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            inArray(posts.threadId, rootIds),
            eq(posts.status, "published"),
            isNotNull(posts.replyToId),
          ),
        )
        .as("ranked_replies");

      const rankedRows = await db
        .select({
          id: rankedReplies.id,
          threadId: rankedReplies.threadId,
        })
        .from(rankedReplies)
        .where(lte(rankedReplies.previewRank, previewCount))
        .orderBy(rankedReplies.threadId, sql`${rankedReplies.previewRank}`);

      const hydratedPosts = await hydratePostsById(
        rankedRows.map((row) => row.id),
      );
      const result = new Map<string, Post[]>();
      for (const row of rankedRows) {
        const post = hydratedPosts.get(row.id);
        if (!post) continue;

        const list = result.get(row.threadId);
        if (list) {
          list.push(post);
          continue;
        }

        result.set(row.threadId, [post]);
      }
      return result;
    },

    async getThreadTimelineContext(rootIds) {
      if (rootIds.length === 0) return new Map();

      // A page of Threads can outgrow one statement's parameter budget — the
      // API lists up to 100. Each Thread lands in one chunk, so every window
      // below still partitions over a whole Thread. The replies come back
      // whole, ranked and ready to hydrate, so the preview is one read.
      const contextRows = await batchQueryRows(
        [...new Set(rootIds)],
        (chunk) => {
          const rankedReplies = db
            .select({
              ...hydratedPostColumns,
              firstReplyRank: sql<number>`CAST(ROW_NUMBER() OVER (
            PARTITION BY ${posts.threadId}
            ORDER BY ${sql.join(threadOrder(), sql`, `)}
          ) AS INTEGER)`.as("first_reply_rank"),
              latestReplyRank: sql<number>`CAST(ROW_NUMBER() OVER (
            PARTITION BY ${posts.threadId}
            ORDER BY ${sql.join(threadOrder("desc"), sql`, `)}
          ) AS INTEGER)`.as("latest_reply_rank"),
              totalReplyCount: sql<number>`CAST(COUNT(*) OVER (
            PARTITION BY ${posts.threadId}
          ) AS INTEGER)`.as("total_reply_count"),
            })
            .from(posts)
            .where(
              and(
                eq(posts.siteId, siteId),
                inArray(posts.threadId, chunk),
                eq(posts.status, "published"),
                isNotNull(posts.replyToId),
              ),
            )
            .as("ranked_replies");

          return db
            .select()
            .from(rankedReplies)
            .where(
              or(
                // One past the leading window: that extra row is never rendered,
                // it is only where the gap link points. Without it the gap has to
                // aim at a reply already on screen.
                lte(rankedReplies.firstReplyRank, THREAD_LEADING_REPLIES + 1),
                lte(rankedReplies.latestReplyRank, THREAD_TRAILING_REPLIES),
              ),
            );
        },
      );

      const hydratedPosts = new Map<string, Post>();
      for (const {
        firstReplyRank: _first,
        latestReplyRank: _latest,
        totalReplyCount: _total,
        ...row
      } of contextRows) {
        const post = hydratePost(row);
        if (post) hydratedPosts.set(post.id, post);
      }

      const contextByThreadId = new Map<
        string,
        {
          leadingReplyIds: Map<number, string>;
          trailingReplyIds: Map<number, string>;
          latestReplyId: string | null;
          firstHiddenReplyId: string | null;
          totalReplyCount: number;
        }
      >();
      for (const row of contextRows) {
        const existing = contextByThreadId.get(row.threadId) ?? {
          leadingReplyIds: new Map<number, string>(),
          trailingReplyIds: new Map<number, string>(),
          latestReplyId: null,
          firstHiddenReplyId: null,
          totalReplyCount: row.totalReplyCount,
        };

        if (row.firstReplyRank <= THREAD_LEADING_REPLIES) {
          existing.leadingReplyIds.set(row.firstReplyRank, row.id);
        }
        if (row.firstReplyRank === THREAD_LEADING_REPLIES + 1) {
          existing.firstHiddenReplyId = row.id;
        }
        if (
          row.latestReplyRank > 1 &&
          row.latestReplyRank <= THREAD_TRAILING_REPLIES
        ) {
          existing.trailingReplyIds.set(row.latestReplyRank, row.id);
        }
        if (row.latestReplyRank === 1) {
          existing.latestReplyId = row.id;
        }

        contextByThreadId.set(row.threadId, existing);
      }

      const result = new Map<string, ThreadTimelineContext>();
      for (const [threadId, context] of contextByThreadId) {
        if (!context.latestReplyId) continue;

        const latestReply = hydratedPosts.get(context.latestReplyId);
        if (!latestReply) continue;

        const hydrateReplyIds = (ids: Array<string | undefined>) =>
          ids
            .map((id) => (id ? hydratedPosts.get(id) : undefined))
            .filter((post): post is Post => post !== undefined);

        const leadingReplies = hydrateReplyIds(
          Array.from({ length: THREAD_LEADING_REPLIES }, (_unused, index) =>
            context.leadingReplyIds.get(index + 1),
          ),
        );
        // Ranked newest-first, so walking down to rank 2 puts them back in
        // thread order. Rank 1 is the hero and is carried separately.
        const trailingReplies = hydrateReplyIds(
          Array.from(
            { length: THREAD_TRAILING_REPLIES - 1 },
            (_unused, index) =>
              context.trailingReplyIds.get(THREAD_TRAILING_REPLIES - index),
          ),
        );
        const firstHiddenReply =
          (context.firstHiddenReplyId
            ? hydratedPosts.get(context.firstHiddenReplyId)
            : undefined) ?? null;

        result.set(threadId, {
          leadingReplies,
          // Left overlapping on purpose. These are the ranked buckets, not the
          // rendered fold: on a short thread a reply lands in both windows, and
          // dropping the duplicate is a presentation rule that `ThreadPreview`
          // and `getThreadHiddenCount` each already apply.
          trailingReplies,
          latestReply,
          // Only a gap target: the query fetches it one past the leading
          // window, and nothing renders it.
          firstHiddenReply,
          totalReplyCount: context.totalReplyCount,
        });
      }

      return result;
    },

    async countFeaturedThreadRoots(options = {}) {
      const conditions = [
        ...buildThreadRootPageConditions(options),
        isNotNull(posts.featuredAt),
      ];

      const rows = await db
        .select({
          count:
            sql<number>`CAST(count(distinct ${posts.threadId}) AS INTEGER)`.as(
              "count",
            ),
        })
        .from(posts)
        .where(and(...conditions));

      return rows[0]?.count ?? 0;
    },

    async listFeaturedThreadRootIds(options = {}) {
      const conditions = [
        ...buildThreadRootPageConditions(options),
        isNotNull(posts.featuredAt),
      ];
      const latestFeaturedPublishedAt =
        sql<number>`MAX(${posts.publishedAt})`.as(
          "latest_featured_published_at",
        );

      let query = db
        .select({
          threadId: posts.threadId,
          latestFeaturedPublishedAt,
        })
        .from(posts)
        .where(and(...conditions))
        .groupBy(posts.threadId)
        .orderBy(desc(latestFeaturedPublishedAt), desc(posts.threadId));

      if (options.limit !== undefined) {
        query = query.limit(options.limit) as typeof query;
      }
      if (options.offset !== undefined) {
        query = query.offset(options.offset) as typeof query;
      }

      const rows = await query;
      return rows.map((row) => row.threadId);
    },

    async getFeaturedThreadTimelineData(rootIds) {
      const result = new Map<string, FeaturedThreadTimelineData>();
      if (rootIds.length === 0) return result;

      const uniqueRootIds = [...new Set(rootIds)];
      const inThreadOrder = () => sql`
        PARTITION BY ${posts.threadId}
        ORDER BY ${sql.join(threadOrder(), sql`, `)}
      `;
      const threadPosition = () =>
        sql<number>`CAST(
          row_number() OVER (${inThreadOrder()}) - 1 AS INTEGER
        )`.as("thread_position");
      const threadPostCount = () =>
        sql<number>`CAST(
          count(*) OVER (PARTITION BY ${posts.threadId}) AS INTEGER
        )`.as("thread_post_count");
      const inRequestedThreads = and(
        eq(posts.siteId, siteId),
        inArray(posts.threadId, uniqueRootIds),
        eq(posts.status, "published"),
      );

      // The Posts shown: the Root, every Featured Post, and the last Post.
      const rankedPosts = db
        .select({
          ...hydratedPostColumns,
          threadPosition: threadPosition(),
          threadPostCount: threadPostCount(),
        })
        .from(posts)
        .where(inRequestedThreads)
        .as("ranked_featured_thread_post");
      const shownQuery = db
        .select()
        .from(rankedPosts)
        .where(
          or(
            eq(rankedPosts.id, rankedPosts.threadId),
            isNotNull(rankedPosts.featuredAt),
            sql`${rankedPosts.threadPosition} = ${rankedPosts.threadPostCount} - 1`,
          ),
        )
        .orderBy(rankedPosts.threadId, sql`${rankedPosts.threadPosition}`);

      // Where each gap points: the Post right after a shown one, when it is
      // hidden itself. Read beside the shown Posts rather than with them, and
      // only as far as its address, since nothing renders it.
      const gapCandidates = db
        .select({
          id: posts.id,
          threadId: posts.threadId,
          slug: hydratedPostColumns.slug,
          featuredAt: posts.featuredAt,
          threadPosition: threadPosition(),
          threadPostCount: threadPostCount(),
          previousPostId: sql<
            string | null
          >`LAG(${posts.id}) OVER (${inThreadOrder()})`.as("previous_post_id"),
          previousFeaturedAt: sql<
            number | null
          >`LAG(${posts.featuredAt}) OVER (${inThreadOrder()})`.as(
            "previous_featured_at",
          ),
        })
        .from(posts)
        .where(inRequestedThreads)
        .as("featured_thread_gap_candidate");
      const gapQuery = db
        .select({
          id: gapCandidates.id,
          threadId: gapCandidates.threadId,
          slug: gapCandidates.slug,
          previousPostId: gapCandidates.previousPostId,
        })
        .from(gapCandidates)
        .where(
          and(
            // Hidden: not the Root, not Featured, not the last Post...
            ne(gapCandidates.id, gapCandidates.threadId),
            isNull(gapCandidates.featuredAt),
            sql`${gapCandidates.threadPosition} < ${gapCandidates.threadPostCount} - 1`,
            // ...right after a shown Post. Nothing follows the last one, so
            // that is the Root or a Featured Post.
            or(
              eq(gapCandidates.previousPostId, gapCandidates.threadId),
              isNotNull(gapCandidates.previousFeaturedAt),
            ),
          ),
        );

      const [rows, gapRows] = await Promise.all([shownQuery, gapQuery]);

      const hydratedById = new Map(
        hydratePosts(
          rows.map(
            ({ threadPosition: _position, threadPostCount: _count, ...row }) =>
              row,
          ),
        ).map((post) => [post.id, post]),
      );

      for (const row of rows) {
        const post = hydratedById.get(row.id);
        if (!post) continue;

        const thread = result.get(row.threadId) ?? {
          posts: [],
          featuredPostIds: [],
          gapTargets: [],
        };
        thread.posts.push({ post, position: row.threadPosition });
        if (row.featuredAt !== null) {
          thread.featuredPostIds.push(row.id);
        }
        result.set(row.threadId, thread);
      }

      for (const row of gapRows) {
        const thread = result.get(row.threadId);
        if (!row.slug || !thread || !row.previousPostId) continue;
        thread.gapTargets.push({
          id: row.id,
          slug: row.slug,
          afterPostId: row.previousPostId,
        });
      }

      return result;
    },

    async countCollectionThreadRoots(collectionId, options = {}) {
      return this.countCollectionThreadRootsForCollections(
        [collectionId],
        options,
      );
    },

    async countCollectionThreadRootsForCollections(
      collectionIds,
      options = {},
    ) {
      const conditions = [
        ...buildThreadRootPageConditions(options),
        buildCollectionMembershipCondition(collectionIds),
      ];

      const rows = await db
        .select({
          count:
            sql<number>`CAST(count(distinct ${posts.threadId}) AS INTEGER)`.as(
              "count",
            ),
        })
        .from(posts)
        .innerJoin(
          threadCollections,
          and(
            eq(threadCollections.siteId, posts.siteId),
            eq(threadCollections.threadId, posts.threadId),
          ),
        )
        .where(and(...conditions));

      return rows[0]?.count ?? 0;
    },

    async countCollectionThreadRootsUpToForCollections(
      collectionIds,
      options = {},
      limit,
    ) {
      const normalizedLimit = Math.max(0, Math.trunc(limit));
      if (normalizedLimit === 0) return 0;

      const conditions = [
        ...buildThreadRootPageConditions(options),
        buildCollectionMembershipCondition(collectionIds),
      ];
      const rows = await db
        .select({ threadId: posts.threadId })
        .from(posts)
        .innerJoin(
          threadCollections,
          and(
            eq(threadCollections.siteId, posts.siteId),
            eq(threadCollections.threadId, posts.threadId),
          ),
        )
        .where(and(...conditions))
        .groupBy(posts.threadId)
        .limit(normalizedLimit);

      return rows.length;
    },

    async listCollectionThreadRootIds(collectionId, options = {}) {
      return this.listCollectionThreadRootIdsForCollections(
        [collectionId],
        options,
      );
    },

    async listCollectionThreadRootIdsForCollections(
      collectionIds,
      options = {},
    ) {
      const { sortedThreads, keys } = buildCollectionThreadSort(
        collectionIds,
        options,
      );

      let query = db
        .select({ threadId: sortedThreads.threadId })
        .from(sortedThreads)
        .orderBy(...listOrderBy(keys));

      if (options.limit !== undefined) {
        query = query.limit(options.limit) as typeof query;
      }
      if (options.offset !== undefined) {
        query = query.offset(options.offset) as typeof query;
      }

      const rows = await query;
      return rows.map((row) => row.threadId);
    },

    async listCollectionThreadRootPage(
      collectionIds,
      options,
      { cursor, limit },
    ) {
      const sort = buildCollectionThreadSort(collectionIds, options);
      const { sortedThreads, keys } = sort;
      // An empty cursor means the first page, as in `listPage`.
      const after = cursor
        ? buildListKeysetCondition(
            keys,
            resolveCollectionThreadCursor(cursor, sort),
          )
        : undefined;

      // One row past the page says whether another page exists.
      const rows = await db
        .select({
          threadId: sortedThreads.threadId,
          sortKey: listSortKeyFields(keys),
        })
        .from(sortedThreads)
        .where(after)
        .orderBy(...listOrderBy(keys))
        .limit(limit + 1);

      const pageRows = rows.slice(0, limit);
      // From the last row read, not the last root hydrated, as in `listPage`.
      const lastRow = pageRows[pageRows.length - 1];
      const nextCursor =
        rows.length > limit && lastRow
          ? encodePostListCursor(
              sort.mode,
              readListSortKeyValues(keys, lastRow.sortKey),
            )
          : null;

      const rootIds = pageRows.map((row) => row.threadId);
      const rootsById = await hydratePostsById(rootIds);
      return {
        posts: rootIds.flatMap((rootId) => {
          const root = rootsById.get(rootId);
          return root ? [root] : [];
        }),
        nextCursor,
      };
    },

    async listCollectionFeedEntries(collectionId, options = {}) {
      return this.listCollectionFeedEntriesForCollections(
        [collectionId],
        options,
      );
    },

    async listCollectionFeedEntriesForCollections(collectionIds, options = {}) {
      const conditions = [
        ...buildThreadRootPageConditions(options),
        buildCollectionMembershipCondition(collectionIds),
      ];
      const threadActivityAt =
        buildCollectionThreadActivityExpr("thread_activity_at");
      const collectedAt = sql<number>`MAX(${threadCollections.createdAt})`.as(
        "collected_at",
      );
      const collectionPinnedAt =
        sql<number>`MAX(coalesce(${threadCollections.pinnedAt}, -1))`.as(
          "collection_pinned_at",
        );
      const pinnedOrder = options.ignoreCollectionPinnedSort
        ? []
        : [desc(collectionPinnedAt)];

      let query = db
        .select({
          threadId: posts.threadId,
          threadActivityAt,
          collectedAt,
          collectionPinnedAt,
        })
        .from(posts)
        .innerJoin(
          threadCollections,
          and(
            eq(threadCollections.siteId, posts.siteId),
            eq(threadCollections.threadId, posts.threadId),
          ),
        )
        .where(and(...conditions))
        .groupBy(posts.threadId)
        .orderBy(...pinnedOrder, desc(threadActivityAt), desc(posts.threadId));

      if (options.limit !== undefined) {
        query = query.limit(options.limit) as typeof query;
      }
      if (options.offset !== undefined) {
        query = query.offset(options.offset) as typeof query;
      }

      const rows = await query;
      const postsById = await hydratePostsById(rows.map((row) => row.threadId));

      return rows.flatMap((row) => {
        const post = postsById.get(row.threadId);
        return post ? [{ post, collectedAt: row.collectedAt }] : [];
      });
    },

    async getPublishedThreads(rootIds, options = {}) {
      const result = new Map<string, Post[]>();
      if (rootIds.length === 0) return result;

      // A feed loads every Thread it renders at once, which can be hundreds.
      // Each Thread lands in one chunk, so its posts keep their order.
      const rows = await batchQueryRows([...new Set(rootIds)], (chunk) => {
        const conditions = [
          eq(posts.siteId, siteId),
          inArray(posts.threadId, chunk),
          eq(posts.status, "published"),
        ];
        if (options.publishedBefore !== undefined) {
          conditions.push(
            sql`${posts.publishedAt} < ${options.publishedBefore}`,
          );
        }
        return db
          .select(hydratedPostColumns)
          .from(posts)
          .where(and(...conditions))
          .orderBy(posts.threadId, ...threadOrder());
      });

      for (const post of hydratePosts(rows)) {
        const thread = result.get(post.threadId);
        if (thread) {
          thread.push(post);
        } else {
          result.set(post.threadId, [post]);
        }
      }

      return result;
    },

    async getThreadTailIds(threadIds, options) {
      const result = new Map<string, string>();
      if (threadIds.length === 0) return result;

      const unique = [...new Set(threadIds)];
      const rows = await db
        .select({
          threadId: posts.threadId,
          id: posts.id,
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            inArray(posts.threadId, unique),
            ...(options?.includeDrafts ? [] : [eq(posts.status, "published")]),
          ),
        )
        .orderBy(posts.threadId, ...threadOrder("desc"));

      for (const row of rows) {
        if (!result.has(row.threadId)) {
          result.set(row.threadId, row.id);
        }
      }
      return result;
    },

    async getDistinctYears(filters, timeZone) {
      const years = await calendarPeriodsOf(filters, "year", timeZone);
      if (!years) return [];

      const rows = await db
        .select({ year: years.expr.as("year") })
        .from(posts)
        .where(years.where)
        .groupBy(years.expr)
        .orderBy(desc(years.expr));

      return rows.map((r) => parseInt(r.year, 10));
    },

    async reindexBodyText(options = {}) {
      const requested = options.limit ?? 50;
      const limit = Math.min(Math.max(Math.trunc(requested), 1), 500);
      const cursor = options.cursor;

      const whereConditions = [eq(posts.siteId, siteId)];
      if (cursor) whereConditions.push(gt(posts.id, cursor));

      // Fetch one extra row to detect end-of-data without a separate COUNT.
      const rows = await db
        .select({
          id: posts.id,
          body: posts.body,
          bodyText: posts.bodyText,
        })
        .from(posts)
        .where(and(...whereConditions))
        .orderBy(asc(posts.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const batch = hasMore ? rows.slice(0, limit) : rows;

      let updated = 0;
      let skipped = 0;

      for (const row of batch) {
        const nextBodyText = row.body
          ? extractBodyText(row.body, { includeLinkHrefs: true })
          : null;
        if (nextBodyText === row.bodyText) {
          skipped++;
          continue;
        }
        await db
          .update(posts)
          .set({ bodyText: nextBodyText })
          .where(and(eq(posts.siteId, siteId), eq(posts.id, row.id)));
        updated++;
      }

      const lastRow = batch.at(-1);
      const lastId = lastRow ? lastRow.id : null;

      return {
        processed: batch.length,
        updated,
        skipped,
        nextCursor: hasMore ? lastId : null,
        done: !hasMore,
      };
    },

    async rebuildBodyHtml(options = {}) {
      const requested = options.limit ?? 50;
      const limit = Math.min(Math.max(Math.trunc(requested), 1), 100);
      const cursor = options.cursor;
      const dryRun = options.dryRun ?? false;

      const siteRows = await db
        .select({ id: sites.id })
        .from(sites)
        .where(eq(sites.id, siteId))
        .limit(1);
      if (!siteRows[0]) {
        throw new NotFoundError("Site");
      }

      const whereConditions = [eq(posts.siteId, siteId)];
      if (cursor) whereConditions.push(gt(posts.id, cursor));

      const rows = await db
        .select({
          id: posts.id,
          format: posts.format,
          title: posts.title,
          body: posts.body,
          bodyHtml: posts.bodyHtml,
          bodyHtmlVersion: posts.bodyHtmlVersion,
        })
        .from(posts)
        .where(and(...whereConditions))
        .orderBy(asc(posts.id))
        .limit(limit + 1);

      const hasMore = rows.length > limit;
      const batch = hasMore ? rows.slice(0, limit) : rows;
      const failures: Array<{ postId: string; error: string }> = [];
      let wouldRebuild = 0;
      let rebuilt = 0;
      let wouldUpgradeFootnotes = 0;
      let upgradedFootnotes = 0;
      let skipped = 0;
      let conflicted = 0;

      for (const row of batch) {
        if (row.bodyHtmlVersion > POST_BODY_HTML_VERSION) {
          skipped++;
          continue;
        }

        let nextBody = row.body;
        let nextBodyHtml: string | null = null;
        let upgradesLegacyFootnotes = false;
        if (row.body !== null) {
          const prepared = tryPreparePostBodyHtml(row.id, row.body);
          if (!prepared.ok) {
            failures.push({ postId: row.id, error: prepared.error });
            continue;
          }
          nextBody = prepared.body;
          nextBodyHtml = prepared.html;
          upgradesLegacyFootnotes = prepared.upgradedLegacyFootnotes;
        }

        if (
          row.bodyHtmlVersion === POST_BODY_HTML_VERSION &&
          row.body === nextBody &&
          row.bodyHtml === nextBodyHtml
        ) {
          skipped++;
          continue;
        }

        wouldRebuild++;
        if (upgradesLegacyFootnotes) wouldUpgradeFootnotes++;
        if (dryRun) continue;

        const bodyCondition =
          row.body === null ? isNull(posts.body) : eq(posts.body, row.body);
        const canonicalBodyChanged = row.body !== nextBody;
        const updates: Partial<typeof posts.$inferInsert> = {
          bodyHtml: nextBodyHtml,
          bodyHtmlVersion: POST_BODY_HTML_VERSION,
        };
        if (canonicalBodyChanged) {
          updates.body = nextBody;
          updates.bodyText = nextBody
            ? extractBodyText(nextBody, { includeLinkHrefs: true })
            : null;
          // Publishing stats counts it again from the new body.
          updates.wordCount = null;

          if (options.summaryConfig) {
            updates.summary =
              row.format === "note" && row.title && nextBody
                ? extractSummary(
                    nextBody,
                    options.summaryConfig.maxParagraphs,
                    options.summaryConfig.maxChars,
                  )
                : null;
          }
        }
        const updatedRows = await db
          .update(posts)
          .set(updates)
          .where(
            and(
              eq(posts.siteId, siteId),
              eq(posts.id, row.id),
              bodyCondition,
              eq(posts.bodyHtmlVersion, row.bodyHtmlVersion),
            ),
          )
          .returning({ id: posts.id });

        if (updatedRows.length === 0) {
          conflicted++;
        } else {
          rebuilt++;
          if (upgradesLegacyFootnotes) upgradedFootnotes++;
        }
      }

      const lastRow = batch.at(-1);
      const lastId = lastRow ? lastRow.id : null;

      return {
        processed: batch.length,
        wouldRebuild,
        rebuilt,
        wouldUpgradeFootnotes,
        upgradedFootnotes,
        skipped,
        conflicted,
        failed: failures.length,
        failures,
        nextCursor: hasMore ? lastId : null,
        done: !hasMore,
        targetVersion: POST_BODY_HTML_VERSION,
      };
    },
  };
}
