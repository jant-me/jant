/**
 * Shared Zod schemas for validation (v2)
 *
 * These schemas ensure type-safe validation of user input
 * from forms, API requests, and other external sources.
 *
 * IMPORTANT: Types are defined in types.ts as the single source of truth.
 * This file only defines Zod validation schemas based on those types.
 */

import { z } from "zod";
import {
  ARCHIVE_LAYOUTS,
  FORMATS,
  STATUSES,
  VISIBILITIES,
  SORT_ORDERS,
  COLLECTION_SORT_ORDERS,
  SMART_COLLECTION_SORT_ORDERS,
  NAV_ITEM_TYPES,
  SYSTEM_NAV_KEY_VALUES,
  MAX_MEDIA_ATTACHMENTS,
  MAX_THREAD_POSTS,
  MAX_COLLECTION_SLUG_LENGTH,
  MAX_COLLECTION_TITLE_LENGTH,
  MAX_COLLECTION_DESCRIPTION_LENGTH,
  MAX_SITE_NAME_LENGTH,
  MAX_SITE_DESCRIPTION_LENGTH,
  MAX_NAV_MORE_LABEL_LENGTH,
  MAX_SITE_FOOTER_LENGTH,
  TEXT_ATTACHMENT_CONTENT_FORMATS,
  CONFIG_FIELDS,
  type ConfigEditorDefinition,
  type ConfigKey,
} from "../types.js";
import {
  formatLanguageList,
  isLocale,
  isValidContentLanguage,
  normalizeContentLanguage,
  parseLanguageList,
} from "../i18n/locales.js";
import { ValidationError } from "./errors.js";
import { createTypeIdSchema, ID_PREFIX } from "./ids.js";
import {
  FILTER_DIMENSION_KEYS,
  FILTER_DIMENSIONS,
  FILTER_MATCH_MODES,
  normalizePostFilterSelection,
  type PostFilterSelection,
} from "./filter-dimensions.js";
import { normalizeSlug } from "./slug-format.js";
import { isReservedPath } from "./constants.js";
import { isFullUrl, sanitizeUrl, normalizePath } from "./url.js";
import { isSupportedTimeZone, normalizeTimeZone } from "./timezones.js";

// =============================================================================
// Shared Transforms
// =============================================================================

/**
 * Strip C0 control characters (except HT, LF, CR) that can break rendering
 * or interfere with FTS5 highlight sentinels (STX/ETX).
 */
// eslint-disable-next-line no-control-regex -- intentionally matching C0 control characters
const CONTROL_CHAR_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

/**
 * Normalize an email address for storage and lookup.
 *
 * @param email - Raw email input
 * @returns Trimmed, lowercased email
 * @example
 * ```ts
 * normalizeEmail("  User@Example.COM ");
 * // Returns: "user@example.com"
 * ```
 */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * A display name to open an account under, before the author has given one.
 *
 * The first setup screen asks for credentials only, so better-auth needs a
 * name it can create the row with; the second screen overwrites it with the
 * site's name. This stands in only for the gap between the two, and for the
 * setup that is abandoned in it — which is why it is the address the author
 * just typed rather than a placeholder they would not recognise.
 *
 * @param email - The normalized address the account is being opened under
 * @returns The part before the `@`, or the whole address when there is none
 * @example
 * ```ts
 * deriveAccountName("owner@example.com");
 * // Returns: "owner"
 * ```
 */
export function deriveAccountName(email: string): string {
  return email.split("@")[0]?.trim() || email;
}

/** Trim, strip control characters, and collapse to undefined when empty. */
function sanitizeText(maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength)
    .transform((s) => s.replace(CONTROL_CHAR_RE, "") || undefined);
}

/** Trim and strip control characters while preserving empty strings. */
function sanitizeSettingText(maxLength: number) {
  return z
    .string()
    .trim()
    .max(maxLength)
    .transform((s) => s.replace(CONTROL_CHAR_RE, ""));
}

/** Trim and strip control characters, preserving omitted fields and using null to clear values on update. */
function sanitizeNullableUpdateText(maxLength: number) {
  return z
    .union([
      z
        .string()
        .trim()
        .max(maxLength)
        .transform((s) => {
          const sanitized = s.replace(CONTROL_CHAR_RE, "");
          return sanitized === "" ? null : sanitized;
        }),
      z.null(),
    ])
    .optional();
}

/** Accept update-time URL clears as null while still validating non-empty URLs. */
function sanitizeNullableUpdateUrl() {
  return z
    .union([
      z
        .string()
        .trim()
        .url()
        .refine((val) => sanitizeUrl(val) !== "", {
          message: "URL must use http:, https:, or mailto: protocol",
        }),
      z
        .string()
        .trim()
        .length(0)
        .transform(() => null),
      z.null(),
    ])
    .optional();
}

/** Whether a number is a valid half-step rating (`0.5`–`5`, or `0` to clear). */
function isValidRatingStep(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 5 &&
    Number.isInteger(value * 2)
  );
}

/** Preserve omitted ratings and normalize explicit clears to null on update. */
function createNullableUpdateRatingSchema() {
  return z
    .union([
      z.number().min(0).max(5).refine(isValidRatingStep, {
        message: "Rating must be in 0.5 increments between 0.5 and 5",
      }),
      z.null(),
    ])
    .optional()
    .transform((value) => (value === 0 ? null : value));
}

/**
 * Post format enum schema
 * Based on FORMATS from types.ts
 */
export const FormatSchema = z.enum(FORMATS);

/**
 * Post status enum schema
 * Based on STATUSES from types.ts
 */
export const StatusSchema = z.enum(STATUSES);

/**
 * A list's `limit`: an integer, clamped to `1`…`max`. A value past either end
 * reads as that end, so a client asking for more than a page holds gets a
 * full page rather than an error; one that isn't an integer answers 400. An
 * empty value reads as absent.
 *
 * @param max - The largest page the list returns
 * @param fallback - The page size when `limit` is absent
 * @returns The schema, for a query string or a JSON body
 * @example
 * ```ts
 * z.object({ limit: pageLimitSchema(100, 20) }).parse({ limit: "500" });
 * // => { limit: 100 }
 * ```
 */
export function pageLimitSchema(max: number, fallback: number) {
  return z
    .preprocess(
      (value) => (value === "" ? undefined : value),
      z.coerce
        .number()
        .int()
        .transform((value) => Math.min(Math.max(value, 1), max))
        .optional(),
    )
    .transform((value) => value ?? fallback)
    .describe(`Page size, 1 to ${max}; default ${fallback}`);
}

/**
 * How a read returns post bodies: `markdown` returns `bodyMarkdown` in place
 * of the rendered fields. Every API read that returns posts takes it.
 */
export const PostContentSchema = z.enum(["markdown"]);

/** A post read's body format, as {@link PostContentSchema} parses it. */
export type PostContent = z.infer<typeof PostContentSchema>;

/**
 * Post/general sort order enum schema
 */
export const SortOrderSchema = z.enum(SORT_ORDERS);

/**
 * Collection sort order enum schema
 */
export const CollectionSortOrderSchema = z.enum(COLLECTION_SORT_ORDERS);

/**
 * Navigation item type enum schema
 */
export const NavItemTypeSchema = z.enum(NAV_ITEM_TYPES);
export const SystemNavKeySchema = z.enum(SYSTEM_NAV_KEY_VALUES);

/**
 * Redirect type, as forms send it ("301") or as the API answers it (301).
 * Parses to the string form; stored as a number.
 */
export const RedirectTypeSchema = z.union([
  z.enum(["301", "302"]),
  z.literal(301).transform(() => "301" as const),
  z.literal(302).transform(() => "302" as const),
]);

/**
 * Custom URL target type enum schema.
 *
 * Every kind a stored path can be, including `archive` — which is read and
 * listed but no longer created. See {@link CreatableCustomUrlTargetTypeSchema}.
 */
export const CustomUrlTargetTypeSchema = z.enum([
  "post",
  "collection",
  "redirect",
  "archive",
]);

/**
 * The target kinds a new custom URL may take.
 *
 * `archive` is absent: hand-typing `format=note&title=none` into a text field
 * is the problem smart collections exist to replace, and a form that stopped
 * offering it while the endpoint still accepted it would not have stopped
 * offering it. Existing archive paths keep working indefinitely.
 */
export const CreatableCustomUrlTargetTypeSchema = z.enum([
  "post",
  "collection",
  "redirect",
]);

/**
 * Rating schema (0.5-5 in 0.5 increments, 0 clears)
 */
export const RatingSchema = z
  .number()
  .min(0)
  .max(5)
  .refine(isValidRatingStep, {
    message: "Rating must be in 0.5 increments between 0.5 and 5",
  })
  .optional()
  .transform((v) => (v === 0 ? undefined : v));

/**
 * Any syntactically valid BCP 47 tag, normalized to canonical case.
 *
 * Deliberately open: Jant ships dashboard catalogs for a handful of locales but
 * content can be written in any language.
 */
export const ContentLanguageSchema = z
  .string()
  .trim()
  .refine(isValidContentLanguage, {
    message: "Enter a valid BCP 47 language tag (e.g. en, zh-Hans, ja).",
  })
  .transform(normalizeContentLanguage);

/** Query parameters for post search over HTTP (`/api/search`, `/api/public/search`) and MCP. */
export const SearchPostsQuerySchema = z.object({
  q: z
    .string({ error: "Query parameter 'q' is required" })
    .trim()
    .min(1, "Query parameter 'q' is required")
    .max(200, "Query parameter 'q' is longer than 200 characters"),
  limit: pageLimitSchema(50, 20),
  format: FormatSchema.optional().describe("Filter by post format"),
  lang: ContentLanguageSchema.optional().describe(
    "Filter by BCP 47 content language tag",
  ),
  collection: z
    .string()
    .trim()
    .min(1)
    .optional()
    .describe("Filter by Collection slug"),
});

const PostIdSchema = createTypeIdSchema(ID_PREFIX.post);
const MediaIdSchema = createTypeIdSchema(ID_PREFIX.media);
const CollectionIdSchema = createTypeIdSchema(ID_PREFIX.collection);
const SmartCollectionIdSchema = createTypeIdSchema(ID_PREFIX.smartCollection);
const CollectionDirectoryItemIdSchema = createTypeIdSchema(
  ID_PREFIX.collectionDirectoryItem,
);
const NavItemIdSchema = createTypeIdSchema(ID_PREFIX.navItem);
const PathIdSchema = createTypeIdSchema(ID_PREFIX.path);

/**
 * An address the author picks, in the form `normalizePath` stores: the
 * characters RFC 3987 lets an address hold with no meaning of their own.
 * That is letters and digits, `-`, `.`, `_`, `~`, and everything outside
 * ASCII except spaces and invisible characters. The two joiners stay in,
 * because Persian, Indic scripts, and emoji are spelled with them.
 *
 * ASCII punctuation can't come first, because a first segment that starts
 * with `_` or `.` belongs to Jant (`isReservedPath`).
 */
export const AUTHOR_PATH_PATTERN =
  /^(?:[a-z0-9]|[^\p{ASCII}\p{Z}\p{C}])(?:[a-z0-9\-._~/]|[^\p{ASCII}\p{Z}\p{C}]|\u200c|\u200d)*$/u;

const AuthorPathSchema = z
  .string()
  .min(1)
  .transform(normalizePath)
  .pipe(
    z
      .string()
      .min(1)
      .regex(
        AUTHOR_PATH_PATTERN,
        "Path can't contain spaces or symbols such as ? # % & +, and can't start with - . _ or ~",
      ),
  );

/**
 * Base post fields (shared between create and update schemas)
 */
const PostFieldsSchema = z.object({
  format: FormatSchema,
  slug: z
    .string()
    .min(1)
    .transform(normalizeSlug)
    .pipe(
      z
        .string()
        .min(1)
        .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/),
    )
    .optional()
    .or(z.literal("").transform(() => undefined)),
  path: AuthorPathSchema.optional().or(
    z.literal("").transform(() => undefined),
  ),
  title: sanitizeText(300)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  sourceName: sanitizeText(300)
    .optional()
    .or(z.literal("").transform(() => undefined)),
  body: z.string().optional(),
  bodyMarkdown: z.string().optional(),
  status: StatusSchema.optional(),
  visibility: z.enum(VISIBILITIES).optional(),
  // The composer sends the flags; the importer and other API clients can
  // send the moments themselves, in Unix seconds like every timestamp.
  pinned: z.boolean().optional(),
  featured: z.boolean().optional(),
  pinnedAt: z.union([z.number().int().positive(), z.null()]).optional(),
  featuredAt: z.union([z.number().int().positive(), z.null()]).optional(),
  url: z
    .url()
    .refine((val) => sanitizeUrl(val) !== "", {
      message: "URL must use http:, https:, or mailto: protocol",
    })
    .optional()
    .or(z.literal("")),
  sourceUrl: z
    .url()
    .refine((val) => sanitizeUrl(val) !== "", {
      message: "URL must use http:, https:, or mailto: protocol",
    })
    .optional()
    .or(z.literal("")),
  quoteText: z.string().optional(),
  rating: RatingSchema,
  collectionIds: z.array(CollectionIdSchema).optional(),
  collectionEntries: z
    .array(
      z.object({
        collectionId: CollectionIdSchema,
        createdAt: z.number().int().positive().optional(),
        position: z.number().int().nonnegative().optional(),
        pinnedAt: z.union([z.number().int().positive(), z.null()]).optional(),
      }),
    )
    .optional(),
  replyToId: PostIdSchema.optional(),
  quietReply: z.boolean().optional(),
  // Content language. The post service normalizes and enforces the
  // thread-uniform rule; this only rejects tags that are not BCP 47 at all.
  language: ContentLanguageSchema.optional().or(
    z.literal("").transform(() => undefined),
  ),
  translationOfId: PostIdSchema.optional(),
  publishedAt: z.number().int().positive().optional(),
  mediaIds: z.array(MediaIdSchema).max(MAX_MEDIA_ATTACHMENTS).optional(),
  mediaAlts: z.record(MediaIdSchema, z.string()).optional(),
});

const ApiMediaAttachmentInputSchema = z.object({
  type: z.literal("media"),
  mediaId: MediaIdSchema,
  alt: z
    .string()
    .max(500)
    .transform((s) => s.replace(CONTROL_CHAR_RE, "").trim())
    .optional()
    .or(z.literal("").transform(() => "")),
});

const ApiTextAttachmentInputSchema = z.object({
  type: z.literal("text"),
  contentFormat: z.enum(TEXT_ATTACHMENT_CONTENT_FORMATS),
  content: z.string().refine((value) => value.trim().length > 0, {
    message: "Text attachments need content.",
  }),
  summary: sanitizeText(300)
    .optional()
    .or(z.literal("").transform(() => undefined)),
});

export const PostAttachmentInputSchema = z.discriminatedUnion("type", [
  ApiMediaAttachmentInputSchema,
  ApiTextAttachmentInputSchema,
]);

const ApiPostFieldsSchema = PostFieldsSchema.omit({
  mediaIds: true,
  mediaAlts: true,
}).extend({
  attachments: z
    .array(PostAttachmentInputSchema)
    .max(MAX_MEDIA_ATTACHMENTS, {
      message: `Posts allow at most ${MAX_MEDIA_ATTACHMENTS} attachments`,
    })
    .optional(),
});

/** Mutual exclusivity: body and bodyMarkdown cannot both be provided */
function refineBodyExclusivity<
  T extends { body?: string | null; bodyMarkdown?: string | null },
>(schema: z.ZodType<T>) {
  return schema.refine((data) => !(data.body && data.bodyMarkdown), {
    message: "Provide either body or bodyMarkdown, not both",
    path: ["bodyMarkdown"],
  });
}

function hasNonEmptyText(value: string | null | undefined): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

/** A field a post's format doesn't allow, or needs and lacks. */
export interface PostFormatIssue {
  path: string;
  message: string;
}

/**
 * The fields a post of this format mustn't carry, and, with `complete`, the
 * ones it must.
 *
 * Create checks both. Update checks only what the body sends against the
 * format the post will have, since a field it leaves out keeps its value.
 *
 * @param format - The post's format after the request
 * @param data - The request's format-specific fields
 * @param options.complete - Whether missing required fields count
 * @returns Every issue found, in field order
 * @example
 * postFormatIssues("note", { sourceName: "Ada" }, { complete: false });
 * // [{ path: "sourceName", message: "Notes can't include a source name." }]
 */
export function postFormatIssues(
  format: string,
  data: {
    title?: string | null;
    sourceName?: string | null;
    url?: string | null;
    sourceUrl?: string | null;
    quoteText?: string | null;
  },
  options: { complete: boolean },
): PostFormatIssue[] {
  const has = {
    url: hasNonEmptyText(data.url),
    sourceUrl: hasNonEmptyText(data.sourceUrl),
    quoteText: hasNonEmptyText(data.quoteText),
    title: hasNonEmptyText(data.title),
    sourceName: hasNonEmptyText(data.sourceName),
  };
  const issues: PostFormatIssue[] = [];

  if (format === "note") {
    if (has.url)
      issues.push({ path: "url", message: "Notes can't include a URL." });
    if (has.quoteText) {
      issues.push({
        path: "quoteText",
        message: "Notes can't include quoted text.",
      });
    }
    if (has.sourceName) {
      issues.push({
        path: "sourceName",
        message: "Notes can't include a source name.",
      });
    }
    if (has.sourceUrl) {
      issues.push({
        path: "sourceUrl",
        message: "Notes can't include a source URL.",
      });
    }
  }

  if (format === "link") {
    if (options.complete && !has.title) {
      issues.push({ path: "title", message: "Link posts need a title." });
    }
    if (options.complete && !has.url) {
      issues.push({ path: "url", message: "Link posts need a URL." });
    }
    if (has.quoteText) {
      issues.push({
        path: "quoteText",
        message: "Link posts can't include quoted text.",
      });
    }
    if (has.sourceName) {
      issues.push({
        path: "sourceName",
        message: "Link posts can't include a source name.",
      });
    }
    if (has.sourceUrl) {
      issues.push({
        path: "sourceUrl",
        message: "Link posts can't include a source URL.",
      });
    }
  }

  if (format === "quote") {
    if (options.complete && !has.quoteText) {
      issues.push({
        path: "quoteText",
        message: "Quote posts need quoted text.",
      });
    }
    if (has.title) {
      issues.push({
        path: "title",
        message: "Quote posts use sourceName instead of title.",
      });
    }
    if (has.url) {
      issues.push({
        path: "url",
        message: "Quote posts use sourceUrl instead of url.",
      });
    }
  }

  return issues;
}

function refineCreatePostFormatShape<
  T extends {
    format: string;
    title?: string;
    sourceName?: string;
    url?: string;
    sourceUrl?: string;
    quoteText?: string;
  },
>(schema: z.ZodType<T>) {
  return schema.superRefine((data, ctx) => {
    for (const issue of postFormatIssues(data.format, data, {
      complete: true,
    })) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [issue.path],
        message: issue.message,
      });
    }
  });
}

/** Mutual exclusivity: slug and path cannot both be provided */
function refineSlugPathExclusivity<T extends { slug?: string; path?: string }>(
  schema: z.ZodType<T>,
) {
  return schema.refine((data) => !(data.slug && data.path), {
    message: "Provide either slug or path, not both",
    path: ["path"],
  });
}

/**
 * Create only: a post's own record timestamps, in Unix seconds. An import or
 * a migration restores them, so "last edited" (feed `<updated>`, sitemap
 * `lastmod`) and Thread order (the root, then replies by creation time, then
 * ID) survive the move.
 * Omitted, both are the time of the request; `updatedAt` alone defaults to
 * `createdAt`.
 */
const RestoredTimestampFields = {
  createdAt: z.number().int().positive().optional(),
  updatedAt: z.number().int().positive().optional(),
};

/**
 * API request body schema for creating a post
 */
export const CreatePostSchema = refineSlugPathExclusivity(
  refineCreatePostFormatShape(
    refineBodyExclusivity(PostFieldsSchema.extend(RestoredTimestampFields)),
  ),
);

export const CreatePostApiSchema = refineSlugPathExclusivity(
  refineCreatePostFormatShape(
    refineBodyExclusivity(ApiPostFieldsSchema.extend(RestoredTimestampFields)),
  ),
);

/**
 * What the composer sends for a new post: the API's create body, plus what it
 * needs to save the text before its files have finished uploading.
 */
export const ComposePostSchema = CreatePostApiSchema.and(
  z.object({
    /** Made in the browser, so a repeated request can't create a second draft. */
    id: createTypeIdSchema(ID_PREFIX.post).optional(),
    /** Files for this draft are on their way; it may be empty until then. */
    attachmentsPending: z.boolean().optional(),
  }),
);

/**
 * Request body schema for the composer's Threads (multiple chained posts).
 * posts[0] is the root; subsequent posts are sequential replies.
 */
export const CreateThreadApiSchema = z.object({
  posts: z
    .array(ComposePostSchema)
    .min(2, "A thread needs at least 2 posts.")
    .max(
      MAX_THREAD_POSTS,
      `Threads can include up to ${MAX_THREAD_POSTS} posts.`,
    ),
  /** When re-editing a thread draft, the root post ID of the old thread to replace */
  replaceThreadId: createTypeIdSchema(ID_PREFIX.post).optional(),
});

/**
 * API request body schema for updating a post
 */
const UpdatePostFieldsSchema = PostFieldsSchema.partial().extend({
  title: sanitizeNullableUpdateText(300),
  sourceName: sanitizeNullableUpdateText(300),
  body: z.string().nullable().optional(),
  bodyMarkdown: z.string().nullable().optional(),
  url: sanitizeNullableUpdateUrl(),
  sourceUrl: sanitizeNullableUpdateUrl(),
  quoteText: z.string().nullable().optional(),
  rating: createNullableUpdateRatingSchema(),
});

// A post's place in a Thread, its translation link, and its creation path are
// set when it's created; an update names none of them.
const UpdatePostApiFieldsSchema = ApiPostFieldsSchema.omit({
  path: true,
  replyToId: true,
  quietReply: true,
  translationOfId: true,
})
  .partial()
  .extend({
    title: sanitizeNullableUpdateText(300),
    sourceName: sanitizeNullableUpdateText(300),
    body: z.string().nullable().optional(),
    bodyMarkdown: z.string().nullable().optional(),
    url: sanitizeNullableUpdateUrl(),
    sourceUrl: sanitizeNullableUpdateUrl(),
    quoteText: z.string().nullable().optional(),
    rating: createNullableUpdateRatingSchema(),
  });

export const UpdatePostSchema = refineSlugPathExclusivity(
  refineBodyExclusivity(UpdatePostFieldsSchema),
);

export const UpdatePostApiSchema = refineSlugPathExclusivity(
  refineBodyExclusivity(UpdatePostApiFieldsSchema),
);

/**
 * API request body schema for creating a navigation item
 */
export const CreateNavItemSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("link"),
    label: sanitizeText(100).pipe(z.string().min(1)),
    url: z
      .string()
      .min(1)
      .refine((val) => sanitizeUrl(val) !== "", {
        message: "URL must use http:, https:, or mailto: protocol",
      }),
    placement: z.enum(["header", "more"]).optional(),
  }),
  z.object({
    type: z.literal("system"),
    systemKey: SystemNavKeySchema,
    placement: z.enum(["header", "more"]).optional(),
  }),
  z.object({
    type: z.literal("collection"),
    collectionId: CollectionIdSchema,
    label: sanitizeText(100).pipe(z.string().min(1)).optional(),
    placement: z.enum(["header", "more"]).optional(),
  }),
  // Placed exactly like a collection — the label follows the target's title
  // and the URL follows its address; only which column holds the key differs.
  z.object({
    type: z.literal("smart_collection"),
    smartCollectionId: SmartCollectionIdSchema,
    label: sanitizeText(100).pipe(z.string().min(1)).optional(),
    placement: z.enum(["header", "more"]).optional(),
  }),
  z.object({
    type: z.literal("page"),
    postId: PostIdSchema,
    label: sanitizeText(100).pipe(z.string().min(1)).optional(),
    placement: z.enum(["header", "more"]).optional(),
  }),
]);

/**
 * API request body schema for updating a navigation item
 */
export const UpdateNavItemSchema = z.object({
  label: sanitizeSettingText(100).optional(),
  url: z
    .string()
    .min(1)
    .refine((val) => sanitizeUrl(val) !== "", {
      message: "URL must use http:, https:, or mailto: protocol",
    })
    .optional(),
  placement: z.enum(["header", "more"]).optional(),
});

export const CollectionDirectoryLabelSchema = z.string().trim().max(60);
export const CollectionDirectoryLinkLabelSchema = sanitizeText(60).pipe(
  z.string().min(1),
);
export const CollectionDirectoryLinkUrlSchema = z
  .string()
  .min(1)
  .refine((val) => sanitizeUrl(val) !== "", {
    message: "URL must use http:, https:, or mailto: protocol",
  });

export const CollectionDescriptionValueSchema = sanitizeText(
  MAX_COLLECTION_DESCRIPTION_LENGTH,
);

export const CreateCollectionDirectoryItemSchema = z.discriminatedUnion(
  "type",
  [
    z.object({
      type: z.literal("divider"),
      label: CollectionDirectoryLabelSchema.nullable().optional(),
    }),
    z.object({
      type: z.literal("link"),
      label: CollectionDirectoryLinkLabelSchema,
      url: CollectionDirectoryLinkUrlSchema,
      description: CollectionDescriptionValueSchema.nullable().optional(),
    }),
  ],
);

/**
 * A row in the collections directory, as the drag surface names it.
 *
 * A placed row is named by its directory row id. A collection or smart
 * collection that has never been placed is named by its own id, because that is
 * all the directory has to render — moving one is what gives it a row.
 */
export const CollectionDirectoryRowIdSchema = z.union([
  CollectionDirectoryItemIdSchema,
  CollectionIdSchema,
  SmartCollectionIdSchema,
]);

export const UpdateCollectionDirectoryItemSchema = z.object({
  label: z.union([CollectionDirectoryLabelSchema, z.null()]).optional(),
  url: CollectionDirectoryLinkUrlSchema.optional(),
  description: CollectionDescriptionValueSchema.nullable().optional(),
});

export {
  CollectionDirectoryItemIdSchema,
  CollectionIdSchema,
  MediaIdSchema,
  NavItemIdSchema,
  PathIdSchema,
  PostIdSchema,
  SmartCollectionIdSchema,
};

/**
 * API request body schema for creating a collection
 */
export const CollectionSlugSchema = z
  .string()
  .min(1)
  .max(MAX_COLLECTION_SLUG_LENGTH, {
    message: `Keep this link under ${MAX_COLLECTION_SLUG_LENGTH} characters.`,
  })
  .refine((value) => !value.includes("+"), {
    message: "Use lowercase letters, numbers, and hyphens only.",
  })
  .transform(normalizeSlug)
  .pipe(
    z
      .string()
      .min(1)
      .max(MAX_COLLECTION_SLUG_LENGTH, {
        message: `Keep this link under ${MAX_COLLECTION_SLUG_LENGTH} characters.`,
      })
      .regex(/^[a-z0-9][a-z0-9-]*[a-z0-9]$|^[a-z0-9]$/)
      .refine((value) => !isReservedPath(value), {
        message: "This link is reserved. Choose something else.",
      }),
  );

export const CollectionTitleSchema = sanitizeText(
  MAX_COLLECTION_TITLE_LENGTH,
).pipe(z.string().min(1));

export const CreateCollectionSchema = z.object({
  slug: CollectionSlugSchema,
  title: CollectionTitleSchema,
  description: CollectionDescriptionValueSchema.optional(),
  sortOrder: CollectionSortOrderSchema.optional(),
});

/**
 * API request body schema for updating a collection
 */
export const UpdateCollectionSchema = CreateCollectionSchema.partial();

/**
 * What a stored selection may hold — the validator a create or update request
 * runs its conditions through.
 *
 * Assembled from the dimension registry rather than restated, so a new
 * dimension is accepted by every endpoint the moment it is declared, and a
 * dimension whose stored vocabulary is narrower than its URL one (`visibility`)
 * is narrow everywhere at once.
 *
 * The registry itself carries plain predicates, not schemas, because the smart
 * collection dialog compiles it into the browser bundle. The Zod wrapper lives
 * here, on the server side of that line, where request bodies are validated and
 * a rejected condition still has to say which one it was.
 */
export const PostFilterSelectionSchema = z
  .object({
    match: z.enum(FILTER_MATCH_MODES).optional(),
    ...Object.fromEntries(
      FILTER_DIMENSION_KEYS.map((key) => [
        key,
        z
          .custom((value) => FILTER_DIMENSIONS[key].storage.isStorable(value), {
            message: `Invalid value for the ${key} condition`,
          })
          .optional(),
      ]),
    ),
  })
  .strict()
  .transform((val) =>
    normalizePostFilterSelection(val as PostFilterSelection),
  ) as unknown as z.ZodType<PostFilterSelection>;

/**
 * API request body schema for creating a smart collection.
 *
 * The conditions come from the dimension registry rather than being restated
 * here, so a new dimension is accepted the moment it is declared and a stored
 * vocabulary narrower than the URL one (`visibility` never being `private`)
 * is narrow at every entry point at once.
 */
export const CreateSmartCollectionSchema = z.object({
  slug: CollectionSlugSchema,
  title: CollectionTitleSchema,
  description: CollectionDescriptionValueSchema.nullable().optional(),
  // Omitted means no conditions, which is the honest spelling of "every post".
  selection: PostFilterSelectionSchema.optional(),
  // Named as a collection's is, and taking the same values.
  sortOrder: z.enum(SMART_COLLECTION_SORT_ORDERS).optional(),
  layout: z.enum(ARCHIVE_LAYOUTS).nullable().optional(),
});

export const UpdateSmartCollectionSchema =
  CreateSmartCollectionSchema.partial();

/** The body of a preview request: the conditions, and nothing else. */
export const SmartCollectionPreviewSchema = z.object({
  selection: PostFilterSelectionSchema.optional(),
});

export const SiteNameSettingSchema = sanitizeSettingText(MAX_SITE_NAME_LENGTH);
export const SiteDescriptionSettingSchema = sanitizeSettingText(
  MAX_SITE_DESCRIPTION_LENGTH,
);
export const SiteFooterSettingSchema = sanitizeSettingText(
  MAX_SITE_FOOTER_LENGTH,
);

export const NavMoreLabelSettingSchema = sanitizeSettingText(
  MAX_NAV_MORE_LABEL_LENGTH,
);

export const UpdateSiteSettingsSchema = z.object({
  siteName: SiteNameSettingSchema,
  siteDescription: SiteDescriptionSettingSchema,
  siteFooter: SiteFooterSettingSchema,
});

const EDITABLE_SETTING_VALUE_SCHEMAS: Partial<
  Record<ConfigKey, z.ZodSchema<string>>
> = {
  SITE_NAME: SiteNameSettingSchema,
  SITE_DESCRIPTION: SiteDescriptionSettingSchema,
  SITE_FOOTER: SiteFooterSettingSchema,
  NAV_MORE_LABEL: NavMoreLabelSettingSchema,
};

/**
 * Normalize a raw string according to a Config Editor control definition.
 *
 * @param definition - Typed editor metadata from the config registry
 * @param value - Raw string received at the HTTP/service boundary
 * @returns Canonical string suitable for the settings key-value store
 * @example
 * ```ts
 * normalizeConfigEditorDefinitionValue({ type: "boolean" }, "true");
 * // "true"
 * ```
 */
export function normalizeConfigEditorDefinitionValue(
  definition: ConfigEditorDefinition,
  value: string,
): string {
  switch (definition.type) {
    case "boolean": {
      const normalized = value.trim().toLowerCase();
      if (normalized !== "true" && normalized !== "false") {
        throw new ValidationError("Choose true or false.");
      }
      return normalized;
    }
    case "string": {
      const normalized = value.trim();
      if (
        definition.maxLength !== undefined &&
        normalized.length > definition.maxLength
      ) {
        throw new ValidationError(
          `Keep this value at ${definition.maxLength} characters or fewer.`,
        );
      }
      return normalized;
    }
    case "number": {
      const normalized = value.trim();
      const parsed = Number(normalized);
      if (!normalized || !Number.isFinite(parsed)) {
        throw new ValidationError("Enter a valid number.");
      }
      if (definition.min !== undefined && parsed < definition.min) {
        throw new ValidationError(
          `Enter a number greater than or equal to ${definition.min}.`,
        );
      }
      if (definition.max !== undefined && parsed > definition.max) {
        throw new ValidationError(
          `Enter a number less than or equal to ${definition.max}.`,
        );
      }
      if (definition.step !== undefined && definition.step > 0) {
        const steps = parsed / definition.step;
        const tolerance = Number.EPSILON * Math.max(1, Math.abs(steps)) * 4;
        if (Math.abs(steps - Math.round(steps)) > tolerance) {
          throw new ValidationError(
            `Enter a number in steps of ${definition.step}.`,
          );
        }
      }
      return String(parsed);
    }
    case "enum": {
      if (definition.options && !definition.options.includes(value)) {
        throw new ValidationError("Choose one of the available options.");
      }
      return value;
    }
  }
}

export function normalizeEditableSettingValue(
  key: ConfigKey,
  value: string,
): string {
  const field = CONFIG_FIELDS[key];
  if (!("editor" in field)) {
    return value;
  }

  const schema = EDITABLE_SETTING_VALUE_SCHEMAS[key];
  let normalized = schema
    ? parseValidated(schema, value)
    : normalizeConfigEditorDefinitionValue(field.editor, value);

  switch (key) {
    case "SITE_NAME":
      if (!normalized) {
        throw new ValidationError(
          "Site name can't be empty. Enter a name or reset this setting.",
        );
      }
      break;
    case "SITE_LANGUAGE":
      if (!isValidContentLanguage(normalized)) {
        throw new ValidationError(
          "Enter a valid BCP 47 language tag, such as en, fi, or zh-Hans.",
        );
      }
      normalized = normalizeContentLanguage(normalized);
      break;
    case "DASHBOARD_LANGUAGE":
      if (normalized && !isLocale(normalized)) {
        throw new ValidationError(
          "Choose a dashboard language Jant is translated into.",
        );
      }
      break;
    case "MULTILINGUAL_ENABLED":
      if (normalized !== "true" && normalized !== "false") {
        throw new ValidationError("Multilingual content is on or off.");
      }
      break;
    case "ADDITIONAL_LANGUAGES":
      // Re-serialized from the parsed form so a hand-written value cannot
      // store blanks, duplicates, or non-canonical casing.
      normalized = formatLanguageList(parseLanguageList(normalized));
      break;
    case "TIME_ZONE":
      if (!isSupportedTimeZone(normalized)) {
        throw new ValidationError("Choose a valid time zone.");
      }
      normalized = normalizeTimeZone(normalized);
      break;
  }

  return normalized;
}

/**
 * API request body schema for creating a custom URL
 */
export const CreateCustomUrlSchema = z.object({
  path: AuthorPathSchema.pipe(z.string().max(512)).transform((p) => `/${p}`),
  targetType: CreatableCustomUrlTargetTypeSchema,
  targetId: z.string().optional(),
  // A path on the site, or an http(s) URL. A path keeps its query string.
  toPath: z
    .string()
    .trim()
    .min(1)
    .max(2048)
    .refine((value) => !isFullUrl(value) || URL.canParse(value), {
      message:
        "Enter a path on this site, such as /new-path, or a full http:// or https:// address.",
    })
    .optional()
    // The settings form sends its destination field for every type.
    .or(z.literal("").transform(() => undefined)),
  redirectType: RedirectTypeSchema.optional(),
});

// =============================================================================
// Auth Schemas
// =============================================================================

/**
 * The first of the two screens a self-hosted site is set up through.
 *
 * Credentials and nothing else. Everything about the site itself waits for the
 * second screen, which is the same screen a hosted site shows — so the two
 * install kinds converge instead of keeping two forms that drift.
 */
export const SetupAccountSchema = z.object({
  email: z
    .string()
    .transform(normalizeEmail)
    .pipe(z.string().email("Invalid email address")),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .max(128),
});

/**
 * Setup on a site whose shell already exists and is already named.
 *
 * A control plane created the site and its owner, so the only thing left to
 * settle is the language its author writes in — the one fact no header, host,
 * or billing record can supply.
 */
export const SetupLanguageSchema = z.object({
  contentLanguage: ContentLanguageSchema,
  /**
   * The Jant Discover answer, from the checkbox on the setup screen.
   *
   * Optional, and absence is not `false`: an older client or a scripted setup
   * sends nothing, and that has to keep meaning "leave the deployment default
   * in force" rather than "the author said no".
   */
  discover: z.boolean().optional(),
});

/**
 * The second of the two self-hosted screens: the same questions the hosted
 * screen asks, plus the name only a self-hosted site is still missing.
 *
 * Which of the two applies is not a property of the form but of the site — a
 * site that already has a name is never asked for one — so the route picks the
 * schema by reading the stored name rather than trusting a field.
 */
export const SetupSiteSchema = SetupLanguageSchema.extend({
  // The message is set twice over on purpose: `.min(1)` catches a field left
  // blank, and the type-level `error` catches a form that carried no field at
  // all. Without the second, a scripted setup is told "expected string,
  // received undefined" — which names nothing the author can act on.
  siteName: z
    .string({ error: "Site name is required" })
    .min(1, "Site name is required"),
});

/** The answers the last setup screen collects from either install kind. */
export type SetupLanguageAnswers = z.infer<typeof SetupLanguageSchema>;

/**
 * Both setup screens' answers at once, for `jant setup`: a self-hosted install
 * set up by its deployment rather than in a browser.
 *
 * Only the credentials are required. Everything the second screen asks has
 * the default an empty answer gets there, and a browser's guesses — its
 * language, its time zone — have no counterpart here.
 */
export const InstanceSetupSchema = SetupAccountSchema.extend({
  siteId: createTypeIdSchema(ID_PREFIX.site).optional(),
  siteName: z
    .string()
    .trim()
    .min(1, "Site name cannot be empty")
    .max(MAX_SITE_NAME_LENGTH)
    .optional(),
  siteLanguage: ContentLanguageSchema.optional(),
  timeZone: z
    .string()
    .refine(isSupportedTimeZone, "Choose a valid time zone.")
    .transform(normalizeTimeZone)
    .optional(),
});

/**
 * Sign-in form validation schema
 */
export const SigninSchema = z.object({
  email: z
    .string()
    .transform(normalizeEmail)
    .pipe(z.string().email("Invalid email address")),
  password: z.string().min(1, "Password is required").max(128),
});

/**
 * Password reset form validation schema
 */
export const ResetPasswordSchema = z
  .object({
    password: z
      .string()
      .min(8, "Password must be at least 8 characters")
      .max(128),
    confirmPassword: z.string().min(1),
    token: z.string().min(1),
  })
  .refine((d) => d.password === d.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

// =============================================================================
// Slug Normalization
// =============================================================================

export { normalizeSlug } from "./slug-format.js";

// =============================================================================
// Form Data Helpers
// =============================================================================

/**
 * Form data helper: safely parse a FormData value with a schema
 *
 * @example
 * ```ts
 * const format = parseFormData(formData, "format", FormatSchema);
 * // format is Format, throws if invalid
 * ```
 */
export function parseFormData<T>(
  formData: FormData,
  key: string,
  schema: z.ZodSchema<T>,
): T {
  const value = formData.get(key);
  if (value === null) {
    throw new ValidationError(`Missing required field: ${key}`);
  }
  return schema.parse(value);
}

/**
 * Form data helper: safely parse optional FormData value with a schema
 *
 * @example
 * ```ts
 * const slug = parseFormDataOptional(formData, "slug", z.string());
 * // slug is string | undefined
 * ```
 */
export function parseFormDataOptional<T>(
  formData: FormData,
  key: string,
  schema: z.ZodSchema<T>,
): T | undefined {
  const value = formData.get(key);
  if (value === null || value === "") {
    return undefined;
  }
  return schema.parse(value);
}

/**
 * Validates attachment count for a post.
 * All formats allow 0-20 attachments.
 *
 * @param attachments - Array of attachments to attach
 * @returns null if valid, error string if invalid
 */
export function validateAttachmentCount(attachments: unknown[]): string | null {
  if (attachments.length > MAX_MEDIA_ATTACHMENTS) {
    return `Posts allow at most ${MAX_MEDIA_ATTACHMENTS} attachments`;
  }
  return null;
}

// =============================================================================
// Multipart form fields
// =============================================================================

/**
 * A file in a multipart form, or `undefined` when the field is missing or
 * holds text. A route that needs the file says so itself.
 */
export const FormFileSchema = z.preprocess(
  (value) => (value instanceof File ? value : undefined),
  z.instanceof(File).optional(),
);

/** A form field's text, or `undefined` when it is empty or holds a file. */
export const FormTextSchema = z.preprocess(
  (value) => (typeof value === "string" && value !== "" ? value : undefined),
  z.string().optional(),
);

/**
 * A positive whole number written in a form field, read as `parseInt` reads
 * it; anything else is left out rather than refused.
 */
export const FormPositiveIntSchema = z.preprocess((value) => {
  const number = typeof value === "string" ? Number.parseInt(value, 10) : 0;
  return number > 0 ? number : undefined;
}, z.number().int().positive().optional());

/**
 * Read a request's JSON body, answering a body that isn't JSON with a
 * ValidationError (400) rather than letting the parse error surface as a 500.
 *
 * @param c - Anything with Hono's `req.json()`, usually the request context
 * @returns The parsed body, to validate with {@link parseValidated}
 * @example
 * ```ts
 * const body = parseValidated(CreatePostApiSchema, await readJsonBody(c));
 * ```
 */
export async function readJsonBody(c: {
  req: { json(): Promise<unknown> };
}): Promise<unknown> {
  try {
    return await c.req.json();
  } catch {
    throw new ValidationError(
      "The request body isn't valid JSON. Send a JSON object with Content-Type: application/json.",
    );
  }
}

/**
 * Parse and validate data against a Zod schema, throwing ValidationError on failure.
 *
 * @param schema - Zod schema to validate against
 * @param data - Data to validate
 * @returns Validated data
 * @example
 * ```ts
 * const body = parseValidated(CreatePostSchema, await readJsonBody(c));
 * ```
 */
export function parseValidated<T>(schema: z.ZodSchema<T>, data: unknown): T {
  const result = schema.safeParse(data);
  if (!result.success) {
    const firstMessage = result.error.issues[0]?.message ?? "Validation failed";
    throw new ValidationError(firstMessage, result.error.flatten());
  }
  return result.data;
}
