/**
 * Drizzle Schema
 *
 * Database schema for Jant v2
 */

import {
  sqliteTable,
  text,
  integer,
  real,
  primaryKey,
  foreignKey,
  index,
  uniqueIndex,
  check,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";
import {
  ARCHIVE_LAYOUTS,
  COLLECTION_DIRECTORY_ENTRY_TYPES,
  COLLECTION_SORT_ORDERS,
  CONTENT_DISPOSITIONS,
  FILTER_MATCH_MODES,
  FORMATS,
  GITHUB_APP_ACCOUNT_TYPES,
  NAV_ITEM_PLACEMENTS,
  NAV_ITEM_TYPES,
  PATH_KINDS,
  PUBLIC_ARCHIVE_VISIBILITIES,
  SITE_DOMAIN_KINDS,
  SITE_MEMBER_ROLES,
  SITE_STATUSES,
  SMART_COLLECTION_SORT_ORDERS,
  STATUSES,
  SYSTEM_NAV_KEY_VALUES,
  UPLOAD_SESSION_STATES,
  VISIBILITIES,
  WANDER_EMBEDDING_STATUSES,
  WANDER_NEIGHBOR_SCOPES,
} from "../types/constants.js";

/**
 * Render a value list as the `IN (...)` body of a CHECK constraint.
 *
 * Every list it is handed comes from `types/constants.ts`. Declaring one
 * locally instead is how a CHECK once shipped missing an enum value: the
 * shared list grew, the schema's private copy did not, and the generated
 * constraint rejected rows the application treats as valid.
 */
function sqlTextEnum(values: readonly string[]) {
  return sql.raw(values.map((value) => `'${value}'`).join(", "));
}

/** Every non-empty comma-joined subset of `values` in declaration order. */
function nonEmptyJoinedSubsets(values: readonly string[]): string[] {
  const result: string[] = [];
  const total = 1 << values.length;
  for (let mask = 1; mask < total; mask += 1) {
    result.push(values.filter((_, idx) => (mask & (1 << idx)) !== 0).join(","));
  }
  return result;
}

// =============================================================================
// Sites
// =============================================================================

export const sites = sqliteTable(
  "site",
  {
    id: text("id").primaryKey(),
    key: text("key").notNull(),
    status: text("status", {
      enum: SITE_STATUSES,
    })
      .notNull()
      .default("active"),
    provisioningIdempotencyKey: text("provisioning_idempotency_key"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_site_key").on(table.key),
    uniqueIndex("uq_site_provisioning_idempotency_key")
      .on(table.provisioningIdempotencyKey)
      .where(sql`${table.provisioningIdempotencyKey} IS NOT NULL`),
    check(
      "chk_site_status",
      sql`${table.status} IN (${sqlTextEnum(SITE_STATUSES)})`,
    ),
  ],
);

export const siteDomains = sqliteTable(
  "site_domain",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    host: text("host").notNull(),
    pathPrefix: text("path_prefix"),
    kind: text("kind", {
      enum: SITE_DOMAIN_KINDS,
    })
      .notNull()
      .default("primary"),
    redirectToPrimary: integer("redirect_to_primary", {
      mode: "boolean",
    })
      .notNull()
      .default(true),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_site_domain_host").on(table.host),
    index("idx_site_domain_site_id").on(table.siteId),
    check(
      "chk_site_domain_kind",
      sql`${table.kind} IN (${sqlTextEnum(SITE_DOMAIN_KINDS)})`,
    ),
  ],
);

export const siteMembers = sqliteTable(
  "site_member",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    userId: text("user_id").notNull(),
    role: text("role", {
      enum: SITE_MEMBER_ROLES,
    })
      .notNull()
      .default("editor"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.userId] }),
    index("idx_site_member_user_id").on(table.userId),
    check(
      "chk_site_member_role",
      sql`${table.role} IN (${sqlTextEnum(SITE_MEMBER_ROLES)})`,
    ),
  ],
);

// =============================================================================
// Posts
// =============================================================================

export const posts = sqliteTable(
  "post",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    format: text("format", {
      enum: FORMATS,
    }).notNull(),
    status: text("status", {
      enum: STATUSES,
    })
      .notNull()
      .default("published"),
    visibility: text("visibility", {
      enum: VISIBILITIES,
    }).default("public"),
    pinnedAt: integer("pinned_at"),
    featuredAt: integer("featured_at"),
    title: text("title"),
    url: text("url"),
    body: text("body"),
    bodyHtml: text("body_html"),
    bodyHtmlVersion: integer("body_html_version").notNull().default(1),
    bodyText: text("body_text"),
    /**
     * Words the post publishes, as Publishing stats counts them
     * (`lib/word-count.ts`). Written with every create and update; NULL until
     * a row written another way (an older version, a snapshot import) is
     * counted, which Publishing stats does the first time it reads the row.
     */
    wordCount: integer("word_count"),
    quoteText: text("quote_text"),
    summary: text("summary"),
    rating: real("rating"),
    previewImageKey: text("preview_image_key"),
    previewKind: text("preview_kind"),
    previewProvider: text("preview_provider"),
    previewIconKey: text("preview_icon_key"),
    replyToId: text("reply_to_id"),
    threadId: text("thread_id").notNull(),
    /**
     * BCP 47 content language in canonical form (`en`, `zh-Hans`).
     *
     * Uniform across a Thread: replies inherit the Root's value on creation and
     * a language change rewrites every row in the Thread. Language filters can
     * therefore be plain column predicates even on member-grained queries.
     *
     * NULL only exists before multilingual content is first enabled; enabling
     * stamps every NULL row with the primary language.
     */
    language: text("language"),
    /**
     * Shared translation-group key (TypeID, `tgr_` prefix). Rows sharing a value
     * are translations of one another — one row per language, no direction.
     *
     * Only ever set on Thread Roots (`thread_id = id`); enforced in the post
     * service rather than by a table CHECK, because adding a CHECK to `post`
     * would make drizzle-kit rebuild the table, which takes the hand edits
     * "Rebuilding a Referenced Table" in `docs/internal/coding-standards.md`
     * describes to keep the rows and search.
     */
    translationGroupId: text("translation_group_id"),
    /**
     * The author added this reply without announcing it. Persisted so both
     * activity timestamps below stay recomputable from the rows alone.
     * Always false on Thread roots.
     */
    quietReply: integer("quiet_reply", { mode: "boolean" })
      .notNull()
      .default(false),
    publishedAt: integer("published_at"),
    /**
     * Root only: newest published_at in the Thread, excluding quiet replies —
     * "last announced". Drives Latest and the feeds.
     */
    lastActivityAt: integer("last_activity_at"),
    /**
     * Root only: newest published_at in the Thread, quiet replies included —
     * "last changed". Drives the archive's updated sort.
     */
    threadUpdatedAt: integer("thread_updated_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_post_reply_to_not_self",
      sql`${table.replyToId} IS NULL OR ${table.replyToId} <> ${table.id}`,
    ),
    check(
      "chk_post_thread_shape",
      sql`(
        ${table.replyToId} IS NULL
        AND ${table.threadId} = ${table.id}
      ) OR (
        ${table.replyToId} IS NOT NULL
        AND ${table.threadId} <> ${table.id}
      )`,
    ),
    uniqueIndex("uq_post_site_id_id").on(table.siteId, table.id),
    foreignKey({
      columns: [table.siteId, table.replyToId],
      foreignColumns: [table.siteId, table.id],
    }),
    foreignKey({
      columns: [table.siteId, table.threadId],
      foreignColumns: [table.siteId, table.id],
    }),
    index("idx_post_site_thread_id").on(table.siteId, table.threadId),
    index("idx_post_site_thread_created").on(
      table.siteId,
      table.threadId,
      table.createdAt,
      table.id,
    ),
    index("idx_post_site_status_published").on(
      table.siteId,
      table.status,
      table.publishedAt,
    ),
    index("idx_post_site_status_activity").on(
      table.siteId,
      table.status,
      table.lastActivityAt,
    ),
    index("idx_post_site_root_published_activity")
      .on(table.siteId, table.lastActivityAt, table.id)
      .where(sql`${table.replyToId} IS NULL AND ${table.status} = 'published'`),
    index("idx_post_site_root_thread_updated")
      .on(table.siteId, table.threadUpdatedAt, table.id)
      .where(sql`${table.replyToId} IS NULL AND ${table.status} = 'published'`),
    index("idx_post_site_root_draft_updated")
      .on(table.siteId, table.updatedAt, table.id)
      .where(sql`${table.replyToId} IS NULL AND ${table.status} = 'draft'`),
    index("idx_post_site_reply_thread_created")
      .on(table.siteId, table.threadId, table.createdAt, table.id)
      .where(
        sql`${table.replyToId} IS NOT NULL AND ${table.status} = 'published'`,
      ),
    index("idx_post_site_featured_thread_published")
      .on(table.siteId, table.threadId, table.publishedAt, table.id)
      .where(
        sql`${table.status} = 'published' AND ${table.featuredAt} IS NOT NULL`,
      ),
    // One Post per language inside a translation group. The `site_id` prefix
    // matches the indexing convention here and lets the same index serve
    // "list the members of this group" without a second index.
    uniqueIndex("uq_post_site_translation_group_language")
      .on(table.siteId, table.translationGroupId, table.language)
      .where(sql`${table.translationGroupId} IS NOT NULL`),
  ],
);

// =============================================================================
// Media
// =============================================================================

export const media = sqliteTable(
  "media",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    postId: text("post_id").references(() => posts.id, {
      onDelete: "set null",
    }),
    filename: text("filename").notNull(),
    originalName: text("original_name").notNull(),
    mimeType: text("mime_type").notNull(),
    size: integer("size").notNull(),
    storageKey: text("storage_key").notNull(),
    provider: text("provider").notNull().default("r2"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    alt: text("alt"),
    position: text("position").notNull().default("a0"),
    blurhash: text("blurhash"),
    waveform: text("waveform"),
    posterKey: text("poster_key"),
    summary: text("summary"),
    chars: integer("chars"),
    mediaKind: text("media_kind").notNull().default("document"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check("chk_media_size_positive", sql`${table.size} > 0`),
    check("chk_media_position_not_blank", sql`trim(${table.position}) <> ''`),
    check(
      "chk_media_dimensions_positive",
      sql`(
        ${table.width} IS NULL OR ${table.width} > 0
      ) AND (
        ${table.height} IS NULL OR ${table.height} > 0
      )`,
    ),
    check(
      "chk_media_chars_nonnegative",
      sql`${table.chars} IS NULL OR ${table.chars} >= 0`,
    ),
    index("idx_media_site_post_id_position").on(
      table.siteId,
      table.postId,
      table.position,
    ),
    uniqueIndex("uq_media_site_post_position")
      .on(table.siteId, table.postId, table.position)
      .where(sql`${table.postId} IS NOT NULL`),
    uniqueIndex("uq_media_provider_storage_key").on(
      table.provider,
      table.storageKey,
    ),
    index("idx_media_site_media_kind_post_id").on(
      table.siteId,
      table.mediaKind,
      table.postId,
    ),
  ],
);

/**
 * Recycle bin for deleted media storage objects. When media is deleted we
 * hard-remove the DB row and immediately delete the object from its original
 * (public) key — so the original URL 404s right away — but first move the bytes
 * to a `trash/` key recorded here. The cleanup sweep deletes the trash object
 * once `purge_after` elapses. `original_key` records where the object lived so
 * it can be restored within the window. Only used when the storage driver
 * supports server-side copy; otherwise deletes are immediate with no recycle.
 */
export const storagePurge = sqliteTable(
  "storage_purge",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    storageKey: text("storage_key").notNull(),
    originalKey: text("original_key").notNull(),
    reason: text("reason"),
    purgeAfter: integer("purge_after").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_storage_purge_provider_key").on(
      table.provider,
      table.storageKey,
    ),
    index("idx_storage_purge_site_provider_due").on(
      table.siteId,
      table.provider,
      table.purgeAfter,
    ),
  ],
);

export const uploadSessions = sqliteTable(
  "upload_session",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    mediaId: text("media_id").notNull(),
    originalName: text("original_name").notNull(),
    filename: text("filename").notNull(),
    provider: text("provider").notNull(),
    expectedContentType: text("expected_content_type").notNull(),
    expectedSize: integer("expected_size").notNull(),
    expectedChecksumSha256: text("expected_checksum_sha256"),
    contentDisposition: text("content_disposition", {
      enum: CONTENT_DISPOSITIONS,
    })
      .notNull()
      .default("inline"),
    tempStorageKey: text("temp_storage_key").notNull(),
    finalStorageKey: text("final_storage_key").notNull(),
    multipartUploadId: text("multipart_upload_id"),
    state: text("state", {
      enum: UPLOAD_SESSION_STATES,
    })
      .notNull()
      .default("pending"),
    expiresAt: integer("expires_at").notNull(),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_upload_session_expected_size_positive",
      sql`${table.expectedSize} > 0`,
    ),
    check(
      "chk_upload_session_state",
      sql`${table.state} IN (${sqlTextEnum(UPLOAD_SESSION_STATES)})`,
    ),
    check(
      "chk_upload_session_content_disposition",
      sql`${table.contentDisposition} IN (${sqlTextEnum(CONTENT_DISPOSITIONS)})`,
    ),
    uniqueIndex("uq_upload_session_media_id").on(table.mediaId),
    uniqueIndex("uq_upload_session_temp_storage_key").on(table.tempStorageKey),
    uniqueIndex("uq_upload_session_final_storage_key").on(
      table.finalStorageKey,
    ),
    index("idx_upload_session_site_state").on(table.siteId, table.state),
    index("idx_upload_session_site_expires_at").on(
      table.siteId,
      table.expiresAt,
    ),
  ],
);

// =============================================================================
// Collections
// =============================================================================

export const collections = sqliteTable(
  "collection",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),
    sortOrder: text("sort_order", {
      enum: COLLECTION_SORT_ORDERS,
    })
      .notNull()
      .default("newest"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_collection_sort_order",
      sql`${table.sortOrder} IN (${sqlTextEnum(COLLECTION_SORT_ORDERS)})`,
    ),
    index("idx_collection_site_created_at").on(table.siteId, table.createdAt),
  ],
);

// =============================================================================
// Smart Collections
// =============================================================================

/**
 * A collection whose members are decided by conditions rather than by tagging.
 *
 * Kept apart from `collection` rather than folded into it. The two share an
 * identity shape — a path registry row, a title, a description — but half the
 * columns of a merged table would be meaningless for half its rows, every query
 * would branch, and a smart collection can filter *by* a collection, which in
 * one table becomes a self-reference and a cycle to defend against. The
 * resemblance belongs in a read model, not in the storage.
 *
 * The condition columns are declared once in `lib/filter-dimensions.ts`; this
 * table is where they land. `NULL` always means "this dimension is not part of
 * the conditions".
 *
 * Never private: `visibility` is constrained to the public archive values, so
 * there is no such thing as a smart collection page that answers 404 to a
 * reader. Per-post visibility still applies exactly as it does on a manual
 * collection page.
 *
 * `collection_id` carries no foreign key, which makes it the one id column here
 * that does not. None of the three actions is the right one: CASCADE would
 * delete a smart collection — a page, with an address — because a collection it
 * filters by went away, SET NULL would silently widen it from "Rust notes" to
 * every post, and RESTRICT can only say `FOREIGN KEY constraint failed`, which
 * no one should ever be shown. The refusal that belongs here is
 * `smartCollections.assertCollectionUnused()`, which names the smart
 * collections standing in the way; a constraint underneath it would add no
 * answer, only turn every bulk delete into an ordering rule nothing enforces.
 *
 * What a dangling id costs is bounded: the condition compiles to an `IN` over a
 * collection no `thread_collection` row carries, so the smart collection matches
 * nothing. Visible and repairable by editing the conditions — not a page that
 * quietly grew to the whole archive.
 */
export const smartCollections = sqliteTable(
  "smart_collection",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description"),

    // --- Conditions (see lib/filter-dimensions.ts) --------------------------
    matchMode: text("match_mode", { enum: FILTER_MATCH_MODES })
      .notNull()
      .default("all"),
    format: text("format"),
    year: text("year"),
    // No foreign key, alone among this schema's id columns — see the note under
    // the table on why this one is held in the service instead.
    collectionId: text("collection_id"),
    /** `any` | `none` | comma-joined MEDIA_KINDS. One folded vocabulary. */
    media: text("media"),
    hasTitle: integer("has_title", { mode: "boolean" }),
    hasReplies: integer("has_replies", { mode: "boolean" }),
    visibility: text("visibility"),

    // --- Presentation (not conditions) --------------------------------------
    sort: text("sort", { enum: SMART_COLLECTION_SORT_ORDERS })
      .notNull()
      .default("newest"),
    /** NULL follows the site's `ARCHIVE_DEFAULT_LAYOUT`. */
    layout: text("layout", { enum: ARCHIVE_LAYOUTS }),

    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_smart_collection_match_mode",
      sql`${table.matchMode} IN (${sqlTextEnum(FILTER_MATCH_MODES)})`,
    ),
    check(
      "chk_smart_collection_format",
      sql`${table.format} IS NULL OR ${table.format} IN (${sqlTextEnum(nonEmptyJoinedSubsets(FORMATS))})`,
    ),
    check(
      "chk_smart_collection_visibility",
      sql`${table.visibility} IS NULL OR ${table.visibility} IN (${sqlTextEnum(nonEmptyJoinedSubsets(PUBLIC_ARCHIVE_VISIBILITIES))})`,
    ),
    check(
      "chk_smart_collection_sort",
      sql`${table.sort} IN (${sqlTextEnum(SMART_COLLECTION_SORT_ORDERS)})`,
    ),
    check(
      "chk_smart_collection_layout",
      sql`${table.layout} IS NULL OR ${table.layout} IN (${sqlTextEnum(ARCHIVE_LAYOUTS)})`,
    ),
    check(
      "chk_smart_collection_year",
      sql`${table.year} IS NULL OR trim(${table.year}) <> ''`,
    ),
    index("idx_smart_collection_site_created_at").on(
      table.siteId,
      table.createdAt,
    ),
    index("idx_smart_collection_site_collection_id").on(
      table.siteId,
      table.collectionId,
    ),
  ],
);

// =============================================================================
// Path Registry (slug + alias + redirect)
// =============================================================================

export const pathRegistry = sqliteTable(
  "path_registry",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    kind: text("kind", {
      enum: ["slug", "alias", "redirect", "archive"],
    }).notNull(),
    postId: text("post_id").references(() => posts.id, {
      onDelete: "cascade",
    }),
    collectionId: text("collection_id").references(() => collections.id, {
      onDelete: "cascade",
    }),
    smartCollectionId: text("smart_collection_id").references(
      () => smartCollections.id,
      { onDelete: "cascade" },
    ),
    redirectToPath: text("redirect_to_path"),
    redirectType: integer("redirect_type"),
    archiveQuery: text("archive_query"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_path_registry_kind",
      sql`${table.kind} IN (${sqlTextEnum(PATH_KINDS)})`,
    ),
    uniqueIndex("uq_path_registry_site_path").on(table.siteId, table.path),
    uniqueIndex("uq_path_registry_site_post_slug")
      .on(table.siteId, table.postId)
      .where(sql`${table.kind} = 'slug' AND ${table.postId} IS NOT NULL`),
    uniqueIndex("uq_path_registry_site_collection_slug")
      .on(table.siteId, table.collectionId)
      .where(sql`${table.kind} = 'slug' AND ${table.collectionId} IS NOT NULL`),
    uniqueIndex("uq_path_registry_site_smart_collection_slug")
      .on(table.siteId, table.smartCollectionId)
      .where(
        sql`${table.kind} = 'slug' AND ${table.smartCollectionId} IS NOT NULL`,
      ),
    index("idx_path_registry_site_post_id").on(table.siteId, table.postId),
    index("idx_path_registry_site_collection_id").on(
      table.siteId,
      table.collectionId,
    ),
    index("idx_path_registry_site_smart_collection_id").on(
      table.siteId,
      table.smartCollectionId,
    ),
    check(
      "chk_path_registry_shape",
      sql`(
        ${table.kind} IN ('slug', 'alias')
        AND (
          (${table.postId} IS NOT NULL AND ${table.collectionId} IS NULL AND ${table.smartCollectionId} IS NULL)
          OR (${table.postId} IS NULL AND ${table.collectionId} IS NOT NULL AND ${table.smartCollectionId} IS NULL)
          OR (${table.postId} IS NULL AND ${table.collectionId} IS NULL AND ${table.smartCollectionId} IS NOT NULL)
        )
        AND ${table.redirectToPath} IS NULL
        AND ${table.redirectType} IS NULL
        AND ${table.archiveQuery} IS NULL
      ) OR (
        ${table.kind} = 'redirect'
        AND ${table.postId} IS NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.redirectToPath} IS NOT NULL
        AND ${table.redirectType} IN (301, 302)
        AND ${table.archiveQuery} IS NULL
      ) OR (
        ${table.kind} = 'archive'
        AND ${table.postId} IS NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.redirectToPath} IS NULL
        AND ${table.redirectType} IS NULL
        AND ${table.archiveQuery} IS NOT NULL
      )`,
    ),
  ],
);

// =============================================================================
// Collection Directory Items (unified ordering for collections, links, and dividers)
// =============================================================================

export const collectionDirectoryItems = sqliteTable(
  "collection_directory_item",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    type: text("type", {
      enum: COLLECTION_DIRECTORY_ENTRY_TYPES,
    }).notNull(),
    collectionId: text("collection_id").references(() => collections.id, {
      onDelete: "cascade",
    }),
    smartCollectionId: text("smart_collection_id").references(
      () => smartCollections.id,
      { onDelete: "cascade" },
    ),
    label: text("label"),
    url: text("url"),
    description: text("description"),
    position: text("position").notNull().default("a0"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_collection_directory_item_type",
      sql`${table.type} IN (${sqlTextEnum(COLLECTION_DIRECTORY_ENTRY_TYPES)})`,
    ),
    index("idx_collection_directory_item_site_collection_id").on(
      table.siteId,
      table.collectionId,
    ),
    index("idx_collection_directory_item_site_smart_collection_id").on(
      table.siteId,
      table.smartCollectionId,
    ),
    uniqueIndex("uq_collection_directory_item_site_position").on(
      table.siteId,
      table.position,
    ),
    uniqueIndex("uq_collection_directory_item_site_collection_once")
      .on(table.siteId, table.collectionId)
      .where(
        sql`${table.type} = 'collection' AND ${table.collectionId} IS NOT NULL`,
      ),
    uniqueIndex("uq_collection_directory_item_site_smart_collection_once")
      .on(table.siteId, table.smartCollectionId)
      .where(
        sql`${table.type} = 'smart_collection' AND ${table.smartCollectionId} IS NOT NULL`,
      ),
    check(
      "chk_collection_directory_item_shape",
      sql`(
        ${table.type} = 'collection'
        AND ${table.collectionId} IS NOT NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.label} IS NULL
        AND ${table.url} IS NULL
      ) OR (
        ${table.type} = 'smart_collection'
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NOT NULL
        AND ${table.label} IS NULL
        AND ${table.url} IS NULL
      ) OR (
        ${table.type} = 'divider'
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.url} IS NULL
      ) OR (
        ${table.type} = 'link'
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.label} IS NOT NULL
        AND ${table.url} IS NOT NULL
      )`,
    ),
    check(
      "chk_collection_directory_item_label",
      sql`${table.type} NOT IN ('collection', 'smart_collection') OR ${table.label} IS NULL`,
    ),
    check(
      "chk_collection_directory_item_description",
      sql`${table.type} = 'link' OR ${table.description} IS NULL`,
    ),
  ],
);

// =============================================================================
// Thread-Collection Junction Table (M:N)
// =============================================================================

export const threadCollections = sqliteTable(
  "thread_collection",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    threadId: text("thread_id")
      .notNull()
      .references(() => posts.id, { onDelete: "cascade" }),
    collectionId: text("collection_id")
      .notNull()
      .references(() => collections.id, { onDelete: "cascade" }),
    createdAt: integer("created_at").notNull(),
    position: integer("position").notNull().default(0),
    pinnedAt: integer("pinned_at"),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.threadId, table.collectionId] }),
    index("idx_thread_collection_site_collection_id").on(
      table.siteId,
      table.collectionId,
    ),
    index("idx_thread_collection_site_collection_created_thread").on(
      table.siteId,
      table.collectionId,
      table.createdAt,
      table.threadId,
    ),
  ],
);

// =============================================================================
// Navigation Items
// =============================================================================

export const navItems = sqliteTable(
  "nav_item",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    type: text("type", {
      enum: NAV_ITEM_TYPES,
    })
      .notNull()
      .default("link"),
    systemKey: text("system_key", {
      enum: SYSTEM_NAV_KEY_VALUES,
    }),
    collectionId: text("collection_id").references(() => collections.id, {
      onDelete: "cascade",
    }),
    smartCollectionId: text("smart_collection_id").references(
      () => smartCollections.id,
      { onDelete: "cascade" },
    ),
    postId: text("post_id").references(() => posts.id, {
      onDelete: "cascade",
    }),
    label: text("label").notNull(),
    url: text("url").notNull(),
    placement: text("placement", {
      enum: NAV_ITEM_PLACEMENTS,
    })
      .notNull()
      .default("header"),
    position: text("position").notNull().default("a0"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    check(
      "chk_nav_item_type",
      sql`${table.type} IN (${sqlTextEnum(NAV_ITEM_TYPES)})`,
    ),
    check(
      "chk_nav_item_placement",
      sql`${table.placement} IN (${sqlTextEnum(NAV_ITEM_PLACEMENTS)})`,
    ),
    check(
      "chk_nav_item_shape",
      sql`(
        ${table.type} = 'link'
        AND ${table.systemKey} IS NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.postId} IS NULL
      ) OR (
        ${table.type} = 'system'
        AND ${table.systemKey} IS NOT NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.postId} IS NULL
      ) OR (
        ${table.type} = 'collection'
        AND ${table.systemKey} IS NULL
        AND ${table.collectionId} IS NOT NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.postId} IS NULL
      ) OR (
        ${table.type} = 'smart_collection'
        AND ${table.systemKey} IS NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NOT NULL
        AND ${table.postId} IS NULL
      ) OR (
        ${table.type} = 'page'
        AND ${table.systemKey} IS NULL
        AND ${table.collectionId} IS NULL
        AND ${table.smartCollectionId} IS NULL
        AND ${table.postId} IS NOT NULL
      )`,
    ),
    uniqueIndex("uq_nav_item_site_position").on(table.siteId, table.position),
    uniqueIndex("uq_nav_item_site_system_key")
      .on(table.siteId, table.systemKey)
      .where(sql`${table.systemKey} IS NOT NULL`),
    uniqueIndex("uq_nav_item_site_collection_id")
      .on(table.siteId, table.collectionId)
      .where(sql`${table.collectionId} IS NOT NULL`),
    uniqueIndex("uq_nav_item_site_smart_collection_id")
      .on(table.siteId, table.smartCollectionId)
      .where(sql`${table.smartCollectionId} IS NOT NULL`),
    uniqueIndex("uq_nav_item_site_post_id")
      .on(table.siteId, table.postId)
      .where(sql`${table.postId} IS NOT NULL`),
  ],
);

// =============================================================================
// Settings (site-scoped key-value)
// =============================================================================

export const settings = sqliteTable(
  "site_setting",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    value: text("value").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.key] }),
    index("idx_site_setting_site_id").on(table.siteId),
  ],
);

// =============================================================================
// API Tokens
// =============================================================================

export const apiTokens = sqliteTable(
  "api_token",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    prefix: text("prefix").notNull(),
    lastUsedAt: integer("last_used_at"),
    createdAt: integer("created_at").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [index("idx_api_token_site_id").on(table.siteId)],
);

// =============================================================================
// better-auth tables
// Note: Using { mode: "timestamp" } so drizzle auto-converts Date <-> integer
// =============================================================================

export const user = sqliteTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: integer("email_verified", { mode: "boolean" })
    .notNull()
    .default(false),
  image: text("image"),
  role: text("role").default("member"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const session = sqliteTable(
  "session",
  {
    id: text("id").primaryKey(),
    expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
    token: text("token").notNull().unique(),
    createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id),
  },
  (table) => [index("idx_session_user_id").on(table.userId)],
);

export const account = sqliteTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: integer("access_token_expires_at", {
    mode: "timestamp",
  }),
  refreshTokenExpiresAt: integer("refresh_token_expires_at", {
    mode: "timestamp",
  }),
  scope: text("scope"),
  password: text("password"),
  createdAt: integer("created_at", { mode: "timestamp" }).notNull(),
  updatedAt: integer("updated_at", { mode: "timestamp" }).notNull(),
});

export const verification = sqliteTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: integer("created_at", { mode: "timestamp" }),
  updatedAt: integer("updated_at", { mode: "timestamp" }),
});

// ---------------------------------------------------------------------------
// GitHub App Installations (junction table: installation ↔ site, many-to-many)
// ---------------------------------------------------------------------------

export const githubAppInstallation = sqliteTable(
  "github_app_installation",
  {
    installationId: text("installation_id").notNull(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    accountLogin: text("account_login").notNull(),
    accountType: text("account_type", {
      enum: GITHUB_APP_ACCOUNT_TYPES,
    }).notNull(),
    accountAvatarUrl: text("account_avatar_url").notNull().default(""),
    addedAt: integer("added_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.installationId, table.siteId] }),
    index("github_app_installation_by_installation").on(table.installationId),
    index("github_app_installation_by_site").on(table.siteId),
    check(
      "chk_github_app_installation_account_type",
      sql`${table.accountType} IN (${sqlTextEnum(GITHUB_APP_ACCOUNT_TYPES)})`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// Telegram bindings (connect a Telegram account to post Notes via a bot)
// ---------------------------------------------------------------------------

export const telegramPendingBindings = sqliteTable(
  "telegram_pending_binding",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    code: text("code").notNull(),
    createdAt: integer("created_at").notNull(),
    expiresAt: integer("expires_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_telegram_pending_binding_site_id").on(table.siteId),
    uniqueIndex("uq_telegram_pending_binding_code").on(table.code),
  ],
);

export const telegramBindings = sqliteTable(
  "telegram_binding",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    botId: text("bot_id").notNull(),
    telegramUserId: text("telegram_user_id").notNull(),
    telegramUsername: text("telegram_username"),
    lastUpdateId: integer("last_update_id"),
    boundAt: integer("bound_at").notNull(),
  },
  (table) => [
    uniqueIndex("uq_telegram_binding_site_id").on(table.siteId),
    uniqueIndex("uq_telegram_binding_bot_user").on(
      table.botId,
      table.telegramUserId,
    ),
  ],
);

/**
 * Short-lived buffer for Telegram album (media_group_id) messages.
 *
 * Telegram splits an album into one webhook update per item, sharing a
 * `media_group_id`. The webhook handler inserts one row per item, sleeps a
 * short window for the rest of the group to arrive, then atomically claims
 * the whole group with `DELETE ... RETURNING` to publish a single post with
 * all attachments. Rows are deleted on flush, so the table stays small.
 */
export const telegramMediaGroupItems = sqliteTable(
  "telegram_media_group_item",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    botId: text("bot_id").notNull(),
    telegramUserId: text("telegram_user_id").notNull(),
    mediaGroupId: text("media_group_id").notNull(),
    chatId: integer("chat_id").notNull(),
    messageId: integer("message_id").notNull(),
    updateId: integer("update_id").notNull(),
    fileId: text("file_id").notNull(),
    mediaKind: text("media_kind").notNull(),
    mimeType: text("mime_type"),
    originalName: text("original_name"),
    captionMarkdown: text("caption_markdown"),
    width: integer("width"),
    height: integer("height"),
    durationSeconds: integer("duration_seconds"),
    /** Telegram `thumbnail.file_id` for videos / previewable documents. */
    posterFileId: text("poster_file_id"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_telegram_media_group_item_group").on(
      table.botId,
      table.mediaGroupId,
    ),
    uniqueIndex("uq_telegram_media_group_item_message").on(
      table.botId,
      table.mediaGroupId,
      table.messageId,
    ),
  ],
);

// =============================================================================
// Rate Limit
// =============================================================================

/**
 * Per-key sliding-window rate-limit counters. Used by the Cloudflare Workers
 * runtime; Node deployments keep the state in memory instead.
 *
 * `key` is typically a scope prefix plus client IP (e.g. "search:1.2.3.4").
 * `window_start` is the aligned start of the window in Unix seconds — we
 * store two adjacent windows per key to support the sliding-window-counter
 * algorithm.
 */
export const rateLimit = sqliteTable(
  "rate_limit",
  {
    key: text("key").notNull(),
    windowStart: integer("window_start").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.key, table.windowStart] })],
);

// =============================================================================
// View Counts
// =============================================================================

/**
 * Page views, pre-aggregated: one row per site, day, page and referrer host,
 * holding a count. A row is a counter, never a visit — ten thousand readers
 * opening one post from one site are one row with `count` ten thousand — so
 * the table grows with the variety of a day's traffic, not its volume, and
 * stores nothing about any reader.
 *
 * `day` is the site's local calendar day (`YYYY-MM-DD`). `page` is a post id
 * for a post page and the request path for any other page (`/`, `/featured`,
 * a collection). `referrer` is the referring host, lowercased with a leading
 * `www.` removed; `""` is a direct or same-site visit. `page` and `referrer`
 * are both `*` on the one overflow row a site-day gets once it holds
 * `VIEW_COUNT_ROWS_PER_SITE_DAY` rows — a site's daily total stays exact while
 * its breakdown stops growing. A Thread read in full in a list counts under
 * its root's id like the Thread's page opened. Rows older than the
 * retention window are swept by the stats service; `services/stats.ts` has
 * the whole policy.
 *
 * The primary key doubles as the only index: every read the stats page makes
 * is a range over a `(site_id, day)` prefix, and a counter update touches no
 * indexed column, so a write costs one row.
 */
export const viewCounts = sqliteTable(
  "view_count",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: text("day").notNull(),
    page: text("page").notNull(),
    referrer: text("referrer").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [
    primaryKey({
      columns: [table.siteId, table.day, table.page, table.referrer],
    }),
    index("idx_view_count_day_site").on(table.day, table.siteId),
  ],
);

/**
 * Views per hour, pre-aggregated per site: the total alone, no page and no
 * referrer. It exists for one chart, today's hours on the Stats page, which
 * the day table cannot draw; today's lists still come from `view_count`.
 * `hour` is the site's local hour, `YYYY-MM-DDTHH`. Rows older than
 * yesterday are swept along with the day table's.
 */
export const viewHours = sqliteTable(
  "view_hour",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    hour: text("hour").notNull(),
    count: integer("count").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.siteId, table.hour] })],
);

// =============================================================================
// MCP OAuth 2.1 Clients & Authorization Codes
// =============================================================================

export const oauthClients = sqliteTable(
  "oauth_client",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    redirectUris: text("redirect_uris").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [index("idx_oauth_client_site_id").on(table.siteId)],
);

export const oauthCodes = sqliteTable(
  "oauth_code",
  {
    id: text("id").primaryKey(),
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    clientId: text("client_id")
      .notNull()
      .references(() => oauthClients.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull().unique(),
    redirectUri: text("redirect_uri").notNull(),
    codeChallenge: text("code_challenge").notNull(),
    scope: text("scope").notNull(),
    expiresAt: integer("expires_at").notNull(),
    usedAt: integer("used_at"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    index("idx_oauth_code_site_id").on(table.siteId),
    index("idx_oauth_code_client_id").on(table.clientId),
  ],
);

// =============================================================================
// Wander — Semantic Embeddings & Precomputed Neighbors
// =============================================================================

export const threadEmbeddings = sqliteTable(
  "thread_embedding",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    threadId: text("thread_id").notNull(),
    language: text("language"),
    contentHash: text("content_hash").notNull(),
    model: text("model").notNull(),
    dimensions: integer("dimensions").notNull(),
    vector: text("vector").notNull(),
    status: text("status", {
      enum: WANDER_EMBEDDING_STATUSES,
    })
      .notNull()
      .default("ready"),
    lastError: text("last_error"),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.siteId, table.threadId] }),
    index("idx_thread_embedding_site_status").on(table.siteId, table.status),
    check(
      "chk_thread_embedding_status",
      sql`${table.status} IN (${sqlTextEnum(WANDER_EMBEDDING_STATUSES)})`,
    ),
  ],
);

export const threadNeighbors = sqliteTable(
  "thread_neighbor",
  {
    siteId: text("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    sourceThreadId: text("source_thread_id").notNull(),
    targetThreadId: text("target_thread_id").notNull(),
    scope: text("scope", {
      enum: WANDER_NEIGHBOR_SCOPES,
    }).notNull(),
    score: integer("score").notNull(),
    rank: integer("rank").notNull(),
    updatedAt: integer("updated_at").notNull(),
  },
  (table) => [
    primaryKey({
      columns: [
        table.siteId,
        table.sourceThreadId,
        table.scope,
        table.targetThreadId,
      ],
    }),
    index("idx_thread_neighbor_source_scope_rank").on(
      table.siteId,
      table.sourceThreadId,
      table.scope,
      table.rank,
    ),
    check(
      "chk_thread_neighbor_scope",
      sql`${table.scope} IN (${sqlTextEnum(WANDER_NEIGHBOR_SCOPES)})`,
    ),
  ],
);
