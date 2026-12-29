/**
 * Export Service
 *
 * Generates a ready-to-use Hugo static site as a ZIP archive.
 *
 * Content layout:
 *   - Each thread root is a Hugo branch bundle
 *     (`content/{root-slug}/_index.md`).
 *   - Each reply is a nested leaf bundle
 *     (`content/{root-slug}/{reply-slug}/index.md`) with
 *     `build: { render: never, list: local }` so only the parent thread
 *     page renders it while it still appears in `.Pages`.
 *   - `/{reply-slug}/` URLs redirect to the parent thread via Hugo's
 *     `aliases:` mechanism and a custom `_default/alias.html` that injects
 *     the reply anchor at runtime.
 *   - Media is emitted next to each bundle as Hugo page resources.
 *
 * Real Hugo templates and CSS are scaffolded as placeholders here and
 * filled in by Commit 5.
 */

import type { PostFilters, PostService } from "./post.js";
import type { PathService } from "./path.js";
import type { CollectionService } from "./collection.js";
import type { MediaService } from "./media.js";
import {
  getDefaultJantAppleTouchIconBytes,
  getDefaultJantFaviconIcoBytes,
} from "../lib/jant-branding.js";
import { getRootActivityAt } from "../db/thread-activity.js";
import { tiptapJsonToMarkdown } from "../lib/tiptap-to-markdown.js";
import { extractBodyText, extractTimelineSummary } from "../lib/summary.js";
import { getMediaUrl, getPublicUrlForProvider } from "../lib/image.js";
import { render as renderMarkdown } from "../lib/markdown.js";
import { formatRelativeAge, toISOString } from "../lib/time.js";
import {
  formatFrontMatter,
  type HugoCollectionRef,
  type HugoFrontMatter,
  type HugoSmartCollectionSelection,
  type JantMedia,
} from "../lib/hugo-markdown.js";
// Shared design tokens — single source of truth for colors, typography,
// and layout variables. Consumed verbatim by both the main site (via
// Tailwind) and the Hugo export (written to static/tokens.css). Using
// ?raw inlines the file contents as a string at build time so the
// Worker bundle ships without any filesystem access.
import TOKENS_CSS from "../styles/tokens.css?raw";

// Placeholder Hugo theme files — real templates and styles land in Commit 5.
// We import them as Vite `?raw` strings so the Worker bundle has no runtime
// filesystem dependency.
import THEME_TOML from "./export-theme/theme.toml?raw";
import THEME_STYLE_MAIN_CSS from "./export-theme/styles/main.css?raw";
// Static-site client bundle — Lit-based lightbox, feed video autoplay, audio
// waveform, and gallery scroll hints. Built by `vite.config.site.ts` into
// `export-theme/assets/client-site.{js,css}` and shipped under the theme's
// reserved `_jant/` static directory so the theme stays version-aligned with
// `@jant/core`. The assets folder is regenerated on every build, so the
// checked-in files are source-of-truth for the most recent release.
import CLIENT_SITE_JS from "./export-theme/assets/client-site.js?raw";
import CLIENT_SITE_CSS from "./export-theme/assets/client-site.css?raw";
import LAYOUT_BASEOF from "./export-theme/layouts/_default/baseof.html?raw";
import LAYOUT_SINGLE from "./export-theme/layouts/_default/single.html?raw";
import LAYOUT_LIST from "./export-theme/layouts/_default/list.html?raw";
import LAYOUT_ALIAS from "./export-theme/layouts/_default/alias.html?raw";
import MARKUP_BLOCKQUOTE from "./export-theme/layouts/_default/_markup/render-blockquote.html?raw";
import LAYOUT_INDEX from "./export-theme/layouts/index.html?raw";
import LAYOUT_POST_LIST from "./export-theme/layouts/post/list.html?raw";
import LAYOUT_FEATURED_LIST from "./export-theme/layouts/featured/list.html?raw";
import LAYOUT_ARCHIVE_LIST from "./export-theme/layouts/archive/list.html?raw";
import LAYOUT_COLLECTIONS_LIST from "./export-theme/layouts/collections/list.html?raw";
import LAYOUT_COLLECTION_SINGLE from "./export-theme/layouts/collection/single.html?raw";
import LAYOUT_SMART_COLLECTION_LIST from "./export-theme/layouts/smart_collection/list.html?raw";
import PARTIAL_JANT_DATA from "./export-theme/layouts/partials/jant-data.html?raw";
import PARTIAL_HEAD from "./export-theme/layouts/partials/head.html?raw";
import PARTIAL_HEADER from "./export-theme/layouts/partials/header.html?raw";
import PARTIAL_FOOTER from "./export-theme/layouts/partials/footer.html?raw";
import PARTIAL_PAGINATION from "./export-theme/layouts/partials/pagination.html?raw";
import PARTIAL_POST_CARD from "./export-theme/layouts/partials/post-card.html?raw";
import PARTIAL_QUOTE_LENGTH from "./export-theme/layouts/partials/quote-length.html?raw";
import PARTIAL_MEDIA_GALLERY from "./export-theme/layouts/partials/media-gallery.html?raw";
import PARTIAL_REPLY from "./export-theme/layouts/partials/reply.html?raw";
import PARTIAL_THREAD_PREVIEW from "./export-theme/layouts/partials/thread-preview.html?raw";
import PARTIAL_FEATURED_THREAD from "./export-theme/layouts/partials/featured-thread.html?raw";
import PARTIAL_SMART_COLLECTION_MEMBERS from "./export-theme/layouts/partials/smart-collection-members.html?raw";
import PARTIAL_COLLECTION_THREADS from "./export-theme/layouts/partials/collection-threads.html?raw";
import PARTIAL_COLLECTION_MEMBERS from "./export-theme/layouts/partials/collection-members.html?raw";
import PARTIAL_LATEST_MEMBERS from "./export-theme/layouts/partials/latest-members.html?raw";
import PARTIAL_FEATURED_MEMBERS from "./export-theme/layouts/partials/featured-members.html?raw";
import LAYOUT_RSS from "./export-theme/layouts/_default/rss.xml?raw";
import PARTIAL_FEED_POST_CONTENT from "./export-theme/layouts/partials/feed-post-content.xml?raw";

import { suggestSyncRepoName } from "../lib/github-sync-repo-name.js";
import {
  encodeNonAscii,
  getPostPath,
  redirectTargetHref,
  toAbsoluteSiteUrl,
} from "../lib/url.js";
import type { StorageDriver } from "../lib/storage.js";
import { base64ToUint8Array } from "../lib/favicon.js";
import { makeZip } from "client-zip";
import {
  SYSTEM_NAV_KEYS,
  isFeedNavKey,
  isListedForReader,
  type Collection,
  type Media,
  type NavItem,
  type PathRecord,
  type Post,
  type SmartCollection,
  type SystemNavKey,
} from "../types.js";

/**
 * Format version written to `data/jant.toml` as `version`. Raise it whenever
 * `jant site import` starts reading a field, or a value of one, that it didn't
 * before: an older importer refuses a version newer than its
 * `SUPPORTED_SITE_EXPORT_VERSION` (kept equal to this by a test) instead of
 * importing the export and silently dropping what it doesn't know.
 * `export-format-version.test.ts` freezes the fields each version reads.
 */
export const SITE_EXPORT_FORMAT_VERSION = 5;

/** A file of the exported Hugo site whose text or bytes the export holds. */
export interface ExportContentFile {
  path: string;
  content: string | Uint8Array;
  /**
   * Scaffolding the destination owns once it exists. A fresh export always
   * carries it — the ZIP is a new tree, and `site export` refuses a non-empty
   * output directory — but GitHub Sync writes it only when the
   * repository does not have it yet, so an edit there survives every later
   * push. Deploy config is the case that needs this: the Worker name has to
   * be corrected by hand when it does not match the Worker already serving
   * the domain.
   */
  scaffoldOnce?: boolean;
}

/**
 * A media file of the exported site, named but not read: the archive streams
 * it from storage as it is written. Reading every bundled file up front held a
 * site's media in memory, and on a Docker site with 3 GB of local media the
 * container was killed before it answered.
 */
export interface ExportStoredFile {
  path: string;
  storageKey: string;
}

/** A file entry in the exported Hugo site. */
export type ExportFile = ExportContentFile | ExportStoredFile;

/**
 * @param file - An export file entry
 * @returns Whether its bytes are still in storage
 * @example
 * if (isStoredExportFile(file)) await readStoredExportFile(file, storage);
 */
export function isStoredExportFile(file: ExportFile): file is ExportStoredFile {
  return "storageKey" in file;
}

/**
 * Read a stored export file's bytes, for a consumer that needs them whole.
 *
 * @param file - A stored export file
 * @param storage - The site's storage
 * @returns The bytes, or null when the object is gone
 * @example
 * const bytes = await readStoredExportFile(file, storage);
 */
export async function readStoredExportFile(
  file: ExportStoredFile,
  storage: StorageDriver,
): Promise<Uint8Array | null> {
  const object = await storage.get(file.storageKey);
  if (!object?.body) return null;
  return new Uint8Array(await new Response(object.body).arrayBuffer());
}

export interface ExportService {
  /** Generate a flat list of files for a complete Hugo site. */
  generateHugoFiles(): Promise<ExportFile[]>;
  /**
   * The Hugo site as a ZIP stream. Stored media is read from storage one file
   * at a time as the stream is consumed, so memory stays flat whatever the
   * size of the site; the archive switches to ZIP64 past 4 GiB.
   */
  generateHugoSite(): Promise<ReadableStream<Uint8Array>>;
}

export interface SiteConfig {
  siteName: string;
  siteUrl: string;
  siteDescription: string;
  siteLanguage: string;
  /** Whether the source site serves per-language browsing views. */
  multilingualEnabled: boolean;
  /** Non-primary content languages, in switcher order. */
  additionalLanguages: readonly string[];
  showJantBrandingOnHome: boolean;
  /** Whether anonymous JSON reads are enabled on the source Jant site. */
  publicApiEnabled: boolean;
  /** Whether the exported Hugo site should emit Atom feeds. */
  rssFeedsEnabled: boolean;
  /** "latest" or "featured" — drives the default RSS nav link in the exported site. */
  mainRssFeed: string;
  /** "list" or "grid" — the layout the exported archive page opens with. */
  archiveDefaultLayout: string;
  /** IANA time zone the site dates posts in. */
  timeZone: string;
  siteFooter: string;
  showHeaderAvatar: boolean;
  /** The author's name for the header's More menu; empty for the default. */
  navMoreLabel: string;
  siteAvatarUrl: string;
  faviconIcoBase64?: string;
  appleTouchIconStorageKey?: string;
  faviconVersion?: string;
  themeId: string;
  defaultThemeId: string;
  fontThemeId: string;
  themeMode: string;
  noindex: boolean;
  themeCss?: string;
  customCss?: string;
  r2PublicUrl?: string;
  s3PublicUrl?: string;
  localPublicUrl?: string;
  imageTransformUrl?: string;
  sitePathPrefix?: string;
  navItems: Pick<
    NavItem,
    | "type"
    | "systemKey"
    | "label"
    | "targetTitle"
    | "url"
    | "position"
    | "placement"
    | "collectionId"
    | "smartCollectionId"
    | "postId"
  >[];
  /** Items per page for Hugo pagination — kept in sync with the main site's PAGE_SIZE. */
  pageSize: number;
  /** Items per archive page — kept in sync with the main site's ARCHIVE_PAGE_SIZE. */
  archivePageSize: number;
  /** Max items per Atom feed — kept in sync with the main site's rssFeedLimit. */
  rssFeedLimit: number;
}

type IconExportMode = "default" | "custom";

type ExportedCollectionDirectoryItem =
  | {
      type: "collection";
      sequence: string;
      slug: string;
      title: string;
      /** Rendered HTML of the collection description, or null if empty. */
      descriptionHtml?: string | null;
      entryCount?: number;
      recentActivityLabel?: string | null;
      recentActivityIso?: string | null;
    }
  | {
      type: "smart_collection";
      sequence: string;
      slug: string;
      title: string;
      descriptionHtml?: string | null;
      entryCount?: number;
      recentActivityLabel?: string | null;
      recentActivityIso?: string | null;
    }
  | {
      type: "divider";
      label: string | null;
    }
  | {
      type: "link";
      sequence: string;
      label: string;
      url: string;
      /** The link description as the author wrote it, or null if empty. */
      description?: string | null;
      /** Rendered HTML of the link description, or null if empty. */
      descriptionHtml?: string | null;
    };

interface ExportCollectionDirectorySourceItem {
  type: "collection" | "smart_collection" | "divider" | "link";
  label?: string | null;
  url?: string | null;
  description?: string | null;
  collection?: {
    id: string;
    slug: string;
    title: string;
    description?: string | null;
    threadCount?: number;
    recentActivityAt?: number;
  };
  smartCollection?: {
    slug: string;
    title: string;
    description?: string | null;
    threadCount?: number;
    recentActivityAt?: number;
  };
}

interface SiteIconAssets {
  faviconBytes: Uint8Array;
  faviconMode: IconExportMode;
  appleTouchBytes: Uint8Array;
  appleTouchMode: IconExportMode;
}

interface ExportedCollectionMetrics {
  threadCount: number;
  recentActivityAt: number;
}

/**
 * A single `collections:` front-matter entry, already resolved to its
 * Hugo-visible slug. Assembled from
 * `collectionService.getCollectionEntriesByThreadIds` + `collectionSlugMap`.
 */
interface ExportedCollectionEntry {
  slug: string;
  /**
   * Denormalized collection title. Kept alongside the slug so the exported
   * front matter can render a tag label without templates having to resolve
   * another page. Optional because legacy call sites may not supply it.
   */
  title?: string;
  /** Unix seconds. */
  collectedAt: number;
  position: number;
  /** Unix seconds, or null when not pinned in this collection. */
  pinnedAt: number | null;
}

function buildDefaultAppleTouchAsset(): Pick<
  SiteIconAssets,
  "appleTouchBytes" | "appleTouchMode"
> {
  return {
    appleTouchBytes: getDefaultJantAppleTouchIconBytes(),
    appleTouchMode: "default",
  };
}

/** Posts read per query while an export walks the site. */
const EXPORT_POST_PAGE_SIZE = 500;

/**
 * Every post the filters match, however many there are. An export used to
 * ask for the first 10,000 and stop there without a word, dropping the rest
 * of a large site, replies included.
 *
 * @param posts - The post service
 * @param filters - What to list
 * @returns All matching posts, in the list order
 */
async function listEveryPost(
  posts: PostService,
  filters: Omit<PostFilters, "limit" | "offset">,
): Promise<Post[]> {
  const all: Post[] = [];
  let cursor: string | undefined;
  do {
    const page = await posts.listPage(filters, {
      cursor,
      limit: EXPORT_POST_PAGE_SIZE,
    });
    all.push(...page.posts);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return all;
}

export function createExportService(
  services: {
    posts: PostService;
    paths: PathService;
    collections: CollectionService;
    media: MediaService;
  },
  siteConfig: SiteConfig,
  deps: {
    storage?: StorageDriver | null;
    /**
     * Whether to bundle media bytes into the exported site under
     * `static/media/`. Defaults to `true` (the `jant site export`
     * archive, which must be self-contained). GitHub Sync passes
     * `false` so media is linked by URL instead — it never reads or
     * base64-encodes attachment bytes.
     */
    bundleMedia?: boolean;
    /**
     * Name of the GitHub repository this export is destined for, when it has
     * one. It decides the Worker name in `wrangler.jsonc`: Cloudflare names a
     * Worker after the repository it was imported from, and requires the two
     * to match. GitHub Sync passes it; a ZIP export has no repository and
     * falls back to the repository name Sync would suggest for the site.
     */
    repoName?: string | null;
  } = {},
): ExportService {
  return {
    async generateHugoFiles() {
      const collectionDirectoryDataPromise =
        typeof services.collections.listDirectoryData === "function"
          ? // The export builds a public static site, so it sees what a
            // signed-out reader sees. Language narrowing is not applied: the
            // export walks every language itself.
            services.collections.listDirectoryData({
              isAuthenticated: false,
              timeZone: siteConfig.timeZone,
            })
          : Promise.resolve(null);

      // 1. Query all data
      const [allPosts, allCollections, collectionDirectoryData] =
        await Promise.all([
          listEveryPost(services.posts, {
            excludeReplies: false,
          }),
          services.collections.list(),
          collectionDirectoryDataPromise,
        ]);

      const allPostIds = allPosts.map((p) => p.id);
      const roots = allPosts.filter((p) => p.replyToId === null);
      const replies = allPosts.filter((p) => p.replyToId !== null);
      const rootPostIds = roots.map((p) => p.id);

      const [
        collectionsByRoot,
        collectionEntriesByThread,
        rawMediaByPost,
        slugMap,
        aliasMap,
        collectionSlugMap,
        standalonePaths,
      ] = await Promise.all([
        // A root's id is its Thread's id.
        services.collections.getCollectionsByThreadIds(rootPostIds),
        services.collections.getCollectionEntriesByThreadIds(rootPostIds),
        services.media.getByPostIds(allPostIds),
        services.paths.getPostSlugMap(allPostIds),
        services.paths.getPostAliases(rootPostIds),
        services.paths.getCollectionSlugMap(allCollections.map((c) => c.id)),
        services.paths.listStandalonePaths(),
      ]);
      // Denormalized title lookup so front-matter collection refs can
      // include a title label without templates having to resolve another
      // page. Source of truth is still `slug` on round-trip; `title` is
      // refreshed from DB on every export.
      const collectionTitleMap = new Map<string, string>();
      for (const collection of allCollections) {
        collectionTitleMap.set(collection.id, collection.title);
      }

      const iconAssets = await buildSiteIconAssets(siteConfig, deps.storage);
      const collectionMetrics = buildExportedCollectionMetrics(
        allCollections,
        allPosts,
        collectionsByRoot,
      );
      // Smart collections travel as their conditions (a section page per
      // smart collection, below): a site importing the export recreates them,
      // and the Hugo theme applies the same conditions to the posts it has, so
      // the page keeps up with the repository instead of freezing the matches
      // of the day it was exported.
      const exportedSmartCollections: {
        smartCollection: SmartCollection;
        selection: HugoSmartCollectionSelection;
      }[] = [];
      const smartCollectionSlugMap = new Map<string, string>();
      for (const smartCollection of collectionDirectoryData?.smartCollections ??
        []) {
        const selection = toExportedSelection(
          smartCollection.selection,
          collectionSlugMap,
        );
        if (!selection) {
          // eslint-disable-next-line no-console -- A dropped page must leave a trace
          console.warn(
            `Export: smart collection /${smartCollection.slug} filters by a collection that no longer exists, so it was left out.`,
          );
          continue;
        }
        smartCollectionSlugMap.set(smartCollection.id, smartCollection.slug);
        exportedSmartCollections.push({ smartCollection, selection });
      }
      const exportableDirectoryItems: ExportCollectionDirectorySourceItem[] =
        collectionDirectoryData?.items
          ? collectionDirectoryData.items
              .filter(
                (item) =>
                  item.type !== "smart_collection" ||
                  (item.smartCollection !== undefined &&
                    smartCollectionSlugMap.has(item.smartCollection.id)),
              )
              .map((item) => ({
                type: item.type,
                label: item.label,
                url: item.url,
                description: item.description,
                collection: item.collection,
                smartCollection: item.smartCollection,
              }))
          : allCollections.map((collection) => ({
              type: "collection" as const,
              collection,
            }));
      const exportedCollectionDirectoryItems =
        buildExportedCollectionDirectoryItems(
          exportableDirectoryItems,
          collectionSlugMap,
          collectionMetrics,
        );

      // 2. Group replies by threadId
      const repliesByThread = new Map<string, Post[]>();
      for (const reply of replies) {
        const list = repliesByThread.get(reply.threadId) ?? [];
        list.push(reply);
        repliesByThread.set(reply.threadId, list);
      }
      // Thread order, as `posts.getThread` reads it: after the root, which
      // leads as `_index.md`, creation time, then ID.
      for (const list of repliesByThread.values()) {
        list.sort(
          (a, b) =>
            a.createdAt - b.createdAt ||
            (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
        );
      }

      // 3. Build file list
      const exportFiles: ExportFile[] = [];
      const bundleMedia = deps.bundleMedia ?? true;

      // Generate thread bundles (root _index.md + per-reply index.md).
      for (const root of roots) {
        const slug = slugMap.get(root.id) ?? root.slug;
        const threadReplies = repliesByThread.get(root.id) ?? [];
        const rootAliases = [...(aliasMap.get(root.id) ?? [])];

        const rootCollectionEntries = buildExportedCollectionEntriesForThread(
          root.id,
          collectionEntriesByThread,
          collectionSlugMap,
          collectionTitleMap,
        );

        const bundleFiles = await buildThreadBundle(
          root,
          threadReplies,
          slug,
          rootAliases,
          rootCollectionEntries,
          slugMap,
          rawMediaByPost,
          siteConfig,
          deps.storage ?? null,
          bundleMedia,
        );
        exportFiles.push(...bundleFiles);
      }

      // Collection landing pages (`content/{slug}/_index.md`), with the
      // custom URLs that name them.
      const collectionAliases = await services.paths.getCollectionAliases(
        allCollections.map((c) => c.id),
      );
      for (const collection of allCollections) {
        const slug = collectionSlugMap.get(collection.id) ?? collection.slug;
        const entryCount =
          collectionMetrics.get(collection.id)?.threadCount ?? 0;
        exportFiles.push({
          path: `content/${slug}/_index.md`,
          content: await buildCollectionSection(
            collection,
            slug,
            entryCount,
            siteConfig.rssFeedsEnabled,
            collectionAliases.get(collection.id) ?? [],
          ),
        });
      }

      // Smart collection landing pages: the conditions, which the theme's
      // `smart-collection-members` partial applies to the exported posts.
      for (const { smartCollection, selection } of exportedSmartCollections) {
        exportFiles.push({
          path: `content/${smartCollection.slug}/_index.md`,
          content: await buildSmartCollectionSection(
            smartCollection,
            selection,
            siteConfig.rssFeedsEnabled,
          ),
        });
      }

      // Section + home scaffolding.
      exportFiles.push({
        path: "hugo.toml",
        content: buildHugoToml(siteConfig),
      });
      exportFiles.push({
        path: "content/_index.md",
        content: await buildHomeSection(siteConfig),
      });
      exportFiles.push({
        path: "content/collections/_index.md",
        content: await buildCollectionsSection(),
      });
      exportFiles.push({
        path: "content/archive/_index.md",
        content: await buildArchiveSection(siteConfig.rssFeedsEnabled),
      });

      const usedSlugs = new Set<string>();
      for (const s of slugMap.values()) usedSlugs.add(s);
      for (const s of collectionSlugMap.values()) usedSlugs.add(s);
      for (const s of smartCollectionSlugMap.values()) usedSlugs.add(s);
      const hasFeaturedSection = !usedSlugs.has("featured");
      if (hasFeaturedSection) {
        exportFiles.push({
          path: "content/featured/_index.md",
          content: await buildFeaturedSection(siteConfig.rssFeedsEnabled),
        });
      }

      // Feed subscribers are the one audience the export can lose silently:
      // their reader polls a `/feed` address that this site does not serve.
      // With feeds off there is nothing to redirect to, and the live site had
      // no feeds to have been subscribed to either. The author's own
      // redirects go in too; an old feed address is often one of them.
      const redirectSections = [
        siteConfig.rssFeedsEnabled
          ? buildFeedRedirects(siteConfig.mainRssFeed, hasFeaturedSection)
          : null,
        buildCustomUrlRedirects(standalonePaths),
      ].filter((section): section is string => section !== null);
      if (redirectSections.length > 0) {
        exportFiles.push({
          path: "static/_redirects",
          content: redirectSections.join("\n"),
        });
      }

      // Single data file consumed by templates via `hugo.Data.jant`. The
      // collection directory lives on the same object as `directory` so
      // everything Jant owns round-trips in one place.
      exportFiles.push({
        path: "data/jant.toml",
        content: buildJantDataToml(
          siteConfig,
          iconAssets,
          exportedCollectionDirectoryItems,
          {
            postSlugs: slugMap,
            collectionSlugs: collectionSlugMap,
            smartCollectionSlugs: smartCollectionSlugMap,
            standalonePaths,
          },
        ),
      });

      // Theme scaffolding (real templates + styles land in Commit 5).
      exportFiles.push({
        path: "themes/jant/theme.toml",
        content: THEME_TOML,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/baseof.html",
        content: LAYOUT_BASEOF,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/single.html",
        content: LAYOUT_SINGLE,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/list.html",
        content: LAYOUT_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/alias.html",
        content: LAYOUT_ALIAS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/_markup/render-blockquote.html",
        content: MARKUP_BLOCKQUOTE,
      });
      exportFiles.push({
        path: "themes/jant/layouts/index.html",
        content: LAYOUT_INDEX,
      });
      exportFiles.push({
        path: "themes/jant/layouts/post/list.html",
        content: LAYOUT_POST_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/featured/list.html",
        content: LAYOUT_FEATURED_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/archive/list.html",
        content: LAYOUT_ARCHIVE_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/collections/list.html",
        content: LAYOUT_COLLECTIONS_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/collection/single.html",
        content: LAYOUT_COLLECTION_SINGLE,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/jant-data.html",
        content: PARTIAL_JANT_DATA,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/head.html",
        content: PARTIAL_HEAD,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/header.html",
        content: PARTIAL_HEADER,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/footer.html",
        content: PARTIAL_FOOTER,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/pagination.html",
        content: PARTIAL_PAGINATION,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/post-card.html",
        content: PARTIAL_POST_CARD,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/media-gallery.html",
        content: PARTIAL_MEDIA_GALLERY,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/quote-length.html",
        content: PARTIAL_QUOTE_LENGTH,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/reply.html",
        content: PARTIAL_REPLY,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/thread-preview.html",
        content: PARTIAL_THREAD_PREVIEW,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/featured-thread.html",
        content: PARTIAL_FEATURED_THREAD,
      });
      exportFiles.push({
        path: "themes/jant/layouts/smart_collection/list.html",
        content: LAYOUT_SMART_COLLECTION_LIST,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/smart-collection-members.html",
        content: PARTIAL_SMART_COLLECTION_MEMBERS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/collection-threads.html",
        content: PARTIAL_COLLECTION_THREADS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/collection-members.html",
        content: PARTIAL_COLLECTION_MEMBERS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/latest-members.html",
        content: PARTIAL_LATEST_MEMBERS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/featured-members.html",
        content: PARTIAL_FEATURED_MEMBERS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/_default/rss.xml",
        content: LAYOUT_RSS,
      });
      exportFiles.push({
        path: "themes/jant/layouts/partials/feed-post-content.xml",
        content: PARTIAL_FEED_POST_CONTENT,
      });

      // Static assets. Load order in the template's <head> is
      // tokens → main → theme → custom (wired up by the Commit 5 partial).
      exportFiles.push({
        path: "themes/jant/static/tokens.css",
        content: TOKENS_CSS,
      });
      exportFiles.push({
        path: "themes/jant/static/main.css",
        content: THEME_STYLE_MAIN_CSS,
      });
      exportFiles.push({
        path: "themes/jant/static/theme.css",
        content: siteConfig.themeCss ?? "",
      });
      exportFiles.push({
        path: "themes/jant/static/custom.css",
        content: siteConfig.customCss ?? "",
      });
      // Client-side interactions: media lightbox, feed video autoplay,
      // audio waveform, gallery scroll hints. Reserved namespace keeps these
      // from colliding with user-authored static files.
      exportFiles.push({
        path: "themes/jant/static/_jant/client-site.js",
        content: CLIENT_SITE_JS,
      });
      exportFiles.push({
        path: "themes/jant/static/_jant/client-site.css",
        content: CLIENT_SITE_CSS,
      });
      exportFiles.push({
        path: "themes/jant/static/favicon.ico",
        content: iconAssets.faviconBytes,
      });
      exportFiles.push({
        path: "themes/jant/static/apple-touch-icon.png",
        content: iconAssets.appleTouchBytes,
      });

      exportFiles.push({
        path: "README.md",
        content: buildReadme(siteConfig, hasFeaturedSection),
      });
      exportFiles.push({
        path: ".gitignore",
        content: buildGitignore(),
      });
      exportFiles.push({
        path: WRANGLER_CONFIG_PATH,
        content: buildWranglerConfig(siteConfig, deps.repoName),
        scaffoldOnce: true,
      });

      return exportFiles;
    },

    async generateHugoSite() {
      const exportFiles = await this.generateHugoFiles();
      const storage = deps.storage ?? null;
      const lastModified = new Date();

      async function* entries() {
        for (const file of exportFiles) {
          if (!isStoredExportFile(file)) {
            yield { name: file.path, lastModified, input: file.content };
            continue;
          }

          const object = storage ? await storage.get(file.storageKey) : null;
          if (!object?.body) {
            // The archive is already streaming; say which file is missing
            // rather than leave it out without a trace.
            // eslint-disable-next-line no-console -- A dropped file must leave a trace
            console.warn(
              `Export: ${file.storageKey} is missing from storage, so ${file.path} is not in the archive.`,
            );
            continue;
          }
          yield { name: file.path, lastModified, input: object.body };
        }
      }

      return makeZip(entries());
    },
  };
}

async function readStorageObjectBytes(
  storage: StorageDriver,
  storageKey: string,
): Promise<Uint8Array | null> {
  const object = await storage.get(storageKey);
  if (!object?.body) {
    return null;
  }

  return new Uint8Array(await new Response(object.body).arrayBuffer());
}

async function buildSiteIconAssets(
  config: SiteConfig,
  storage?: StorageDriver | null,
): Promise<SiteIconAssets> {
  const faviconMode: IconExportMode = config.faviconIcoBase64
    ? "custom"
    : "default";
  const faviconBytes = config.faviconIcoBase64
    ? base64ToUint8Array(config.faviconIcoBase64)
    : getDefaultJantFaviconIcoBytes();

  if (!config.appleTouchIconStorageKey) {
    return {
      faviconBytes,
      faviconMode,
      ...buildDefaultAppleTouchAsset(),
    };
  }

  if (!storage) {
    return {
      faviconBytes,
      faviconMode,
      ...buildDefaultAppleTouchAsset(),
    };
  }

  let appleTouchBytes: Uint8Array | null;
  try {
    appleTouchBytes = await readStorageObjectBytes(
      storage,
      config.appleTouchIconStorageKey,
    );
  } catch {
    return {
      faviconBytes,
      faviconMode,
      ...buildDefaultAppleTouchAsset(),
    };
  }

  if (!appleTouchBytes) {
    return {
      faviconBytes,
      faviconMode,
      ...buildDefaultAppleTouchAsset(),
    };
  }

  return {
    faviconBytes,
    faviconMode,
    appleTouchBytes,
    appleTouchMode: "custom",
  };
}

// ---------------------------------------------------------------------------
// Thread bundle generation
// ---------------------------------------------------------------------------

function buildExportedCollectionEntriesForThread(
  threadId: string,
  collectionEntriesByThread: Map<
    string,
    {
      collectionId: string;
      createdAt: number;
      position: number;
      pinnedAt: number | null;
    }[]
  >,
  collectionSlugMap: Map<string, string>,
  collectionTitleMap: Map<string, string>,
): ExportedCollectionEntry[] {
  const entries = collectionEntriesByThread.get(threadId) ?? [];
  const resolved: ExportedCollectionEntry[] = [];
  for (const entry of entries) {
    const slug = collectionSlugMap.get(entry.collectionId);
    if (!slug) continue;
    const title = collectionTitleMap.get(entry.collectionId);
    resolved.push({
      slug,
      title,
      collectedAt: entry.createdAt,
      position: entry.position,
      pinnedAt: entry.pinnedAt,
    });
  }
  return resolved;
}

/**
 * Whether the site's timeline cuts this post's text short.
 *
 * Shares the boundary with the served feed rather than approximating it: Hugo
 * has its own summary rule and would cut somewhere else, so the answer is
 * computed here and carried as front matter.
 *
 * @param post - The post being exported
 * @returns true when the timeline shows less than the post's page
 * @example
 * isPostTruncated(longArticle); // true
 */
function isPostTruncated(post: Post): boolean {
  if (post.format === "quote") return false;
  return (
    extractTimelineSummary(post.body, post.format === "note" && !!post.title, {
      namespace: post.id,
    })?.hasMore === true
  );
}

function collectionEntriesToRefs(
  entries: readonly ExportedCollectionEntry[],
): HugoCollectionRef[] {
  return entries.map((entry) => ({
    slug: entry.slug,
    title: entry.title,
    collected_at: toISOString(entry.collectedAt),
    position: entry.position,
    pinned_at: entry.pinnedAt !== null ? toISOString(entry.pinnedAt) : null,
  }));
}

interface MediaEmission {
  /** Flat `media:` front-matter entry. */
  entry: JantMedia;
  /**
   * Site-relative path under `static/` where the primary bytes should
   * land, or null when the media is linked by URL and no bytes need to
   * be emitted.
   */
  inlinePath: string | null;
  /**
   * Site-relative path under `static/` where the poster bytes should
   * land, or null when there's no poster or the poster is linked by URL.
   */
  inlinePosterPath: string | null;
}

/**
 * Build a flat `media:` entry for a Media record plus a decision about
 * whether the primary bytes (and poster) should be bundled into the
 * export's `static/media/` directory.
 *
 * When the media's provider has a reachable public URL (R2/S3/local
 * proxy configured with a `*_public_url`), `src` points at that absolute
 * URL and no bytes are emitted — the exported site stays small and the
 * media keeps being served from wherever it already lives.
 *
 * Otherwise behavior depends on `bundleMedia`:
 * - `true` (the `jant site export` archive): bytes are written to
 *   `static/media/{id}.ext` and `src` is the site-relative path, so the
 *   archive is self-contained.
 * - `false` (GitHub Sync): no bytes are emitted. `src` falls back to the
 *   site's own URL so it stays an absolute, resolvable link — the worker
 *   already serves these objects at `/{storageKey}`. This keeps Sync
 *   from reading and base64-encoding every attachment on every push.
 *
 * When `bundleMedia` is false but the site URL is unknown, bundling is
 * used as a last resort to avoid emitting a broken relative link.
 */
function buildMediaEmission(
  media: Media,
  siteConfig: SiteConfig,
  bundleMedia: boolean,
): MediaEmission {
  const dedicatedPublicUrl = getPublicUrlForProvider(
    media.provider,
    siteConfig.r2PublicUrl,
    siteConfig.s3PublicUrl,
    siteConfig.localPublicUrl,
  );
  const siteFallbackUrl =
    !bundleMedia && siteConfig.siteUrl.trim() ? siteConfig.siteUrl : undefined;
  const mediaBaseUrl = dedicatedPublicUrl || siteFallbackUrl;
  const hasRemoteUrl = Boolean(mediaBaseUrl);

  const ext = extOfFilename(media.filename);
  const localName = `${media.id}${ext}`;
  const localPath = `/media/${localName}`;
  const src = hasRemoteUrl
    ? getMediaUrl(media.storageKey, mediaBaseUrl)
    : localPath;

  const entry: JantMedia = {
    id: media.id,
    kind: media.mediaKind,
    src,
    position: parsePositionForSort(media.position),
  };
  if (media.alt !== null && media.alt !== "") entry.alt = media.alt;
  if (media.width !== null) entry.width = media.width;
  if (media.height !== null) entry.height = media.height;
  if (media.blurhash !== null && media.blurhash !== "")
    entry.blurhash = media.blurhash;
  if (media.originalName) entry.original_name = media.originalName;
  if (media.mimeType) entry.mime_type = media.mimeType;
  if (typeof media.size === "number") entry.size = media.size;
  if (media.waveform) entry.waveform = media.waveform;
  if (media.summary) entry.summary = media.summary;
  if (typeof media.chars === "number") entry.chars = media.chars;
  if (media.durationSeconds !== null && media.durationSeconds !== undefined) {
    entry.duration_seconds = media.durationSeconds;
  }

  let inlinePosterPath: string | null = null;
  if (media.posterKey) {
    const posterExt = extOfStorageKey(media.posterKey);
    const posterLocalName = `${media.id}-poster.${posterExt}`;
    entry.poster = hasRemoteUrl
      ? getMediaUrl(media.posterKey, mediaBaseUrl)
      : `/media/${posterLocalName}`;
    if (!hasRemoteUrl) {
      inlinePosterPath = `static/media/${posterLocalName}`;
    }
  }

  return {
    entry,
    inlinePath: hasRemoteUrl ? null : `static/media/${localName}`,
    inlinePosterPath,
  };
}

function parsePositionForSort(position: string): number {
  // Fractional indexing keys sort lexicographically, but downstream
  // consumers (and the UI) expect a numeric fallback. Keep a stable
  // ordering by hashing the string into an integer.
  let hash = 0;
  for (let i = 0; i < position.length; i++) {
    hash = (hash * 31 + position.charCodeAt(i)) | 0;
  }
  return hash;
}

function extOfFilename(filename: string): string {
  const dot = filename.lastIndexOf(".");
  return dot >= 0 ? filename.slice(dot) : "";
}

function extOfStorageKey(key: string): string {
  const dot = key.lastIndexOf(".");
  return dot >= 0 ? key.slice(dot + 1) : "webp";
}

/**
 * Build a complete set of ExportFile entries for a single thread bundle:
 * the root `_index.md`, one `index.md` per reply, and resource blobs for
 * attached media when the storage driver can fetch them.
 */
async function buildThreadBundle(
  root: Post,
  threadReplies: Post[],
  rootSlug: string,
  rootAliases: string[],
  rootCollectionEntries: ExportedCollectionEntry[],
  slugMap: Map<string, string>,
  mediaByPost: Map<string, Media[]>,
  siteConfig: SiteConfig,
  storage: StorageDriver | null,
  bundleMedia: boolean,
): Promise<ExportFile[]> {
  const files: ExportFile[] = [];
  const featuredPosts = [root, ...threadReplies].filter(
    (post) => post.status === "published" && post.featuredAt !== null,
  );
  const featuredPostIds = featuredPosts.map((post) => post.id);
  const featuredSortAt = featuredPosts.reduce<number | null>(
    (latest, post) =>
      Math.max(latest ?? -1, post.publishedAt ?? post.createdAt),
    null,
  );

  // Root aliases = historical root slugs + every reply slug (so
  // /{reply-slug}/ gets a Hugo alias page that redirects/anchors to
  // the thread root).
  //
  // A draft or private root is not built, so its alias pages would have no
  // target: Hugo still writes them, `.Permalink` resolves to the empty
  // string, and the result is a page that redirects to itself. The thread
  // is unpublished, so its historical URLs are unpublished with it.
  const rootIsUnpublished =
    root.status === "draft" || root.visibility === "private";
  const aliases: string[] = [];
  if (!rootIsUnpublished) {
    aliases.push(...rootAliases);
    for (const reply of threadReplies) {
      const replySlug = slugMap.get(reply.id) ?? reply.slug;
      aliases.push(`/${replySlug}/`);
    }
  }

  // The `<id>` Jant's feeds give this Thread's entry, kept as the string it
  // was. A reader recognises an entry it has seen by that string alone, and
  // the Hugo page's own URL differs from it — a trailing slash always, and
  // the slug where Jant uses a custom path — so an exported feed that used
  // the page URL would show every entry to every subscriber again after the
  // move. RFC 4287 §4.2.6 asks for exactly this: an entry's ID must not
  // change when its feed is migrated or exported.
  const siteUrl = siteConfig.siteUrl.trim();
  const feedId =
    !rootIsUnpublished && siteUrl
      ? toAbsoluteSiteUrl(
          getPostPath(rootSlug, rootAliases[0]),
          siteUrl,
          siteConfig.sitePathPrefix,
        )
      : undefined;

  // Root front matter.
  const rootMedia = mediaByPost.get(root.id) ?? [];
  const rootEmissions = rootMedia.map((m) =>
    buildMediaEmission(m, siteConfig, bundleMedia),
  );
  const rootMediaList = rootEmissions.map((e) => e.entry);
  const rootFrontMatter: HugoFrontMatter = {
    id: root.id,
    title: root.format !== "quote" ? (root.title ?? undefined) : undefined,
    date:
      root.publishedAt !== null
        ? toISOString(root.publishedAt)
        : toISOString(root.createdAt),
    created:
      root.publishedAt !== null && root.createdAt !== root.publishedAt
        ? toISOString(root.createdAt)
        : undefined,
    updated:
      root.updatedAt && root.updatedAt !== root.publishedAt
        ? toISOString(root.updatedAt)
        : undefined,
    // `updated` only reflects edits to the root post itself; when a reply
    // lands, it does NOT bump. For RSS we want the thread's last activity
    // (max of all published reply timestamps) so readers re-surface a
    // thread when a new reply appears. Kept alongside `updated` so the
    // importer round-trips cleanly.
    last_activity_at:
      root.lastActivityAt !== null && root.lastActivityAt !== root.publishedAt
        ? toISOString(root.lastActivityAt)
        : undefined,
    slug: rootSlug,
    type: "post",
    draft: rootIsUnpublished ? true : undefined,
    aliases: aliases.length > 0 ? aliases : undefined,
    feed_id: feedId,
    // An Unlisted Thread's page is built, so its link keeps working, but no
    // page collection includes it: not Latest, the archive, a collection, a
    // feed, or the sitemap.
    build: root.visibility === "unlisted" ? { list: "never" } : undefined,
    sitemap: root.visibility === "unlisted" ? { disable: true } : undefined,
    format: root.format,
    status: root.status,
    visibility: root.visibility,
    // Language is Thread-uniform, so only the root emits it; the importer
    // re-derives replies from their root. `translation_group` is an opaque
    // shared key — importing the whole site keeps translated posts linked.
    language: root.language ?? undefined,
    translation_group: root.translationGroupId ?? undefined,
    summary_text: getArchiveSummaryText(root) ?? undefined,
    truncated: isPostTruncated(root) || undefined,
    link_url: root.format === "link" && root.url ? root.url : undefined,
    source_name: root.format === "quote" && root.title ? root.title : undefined,
    source_url: root.format === "quote" && root.url ? root.url : undefined,
    quote_text: root.quoteText ?? undefined,
    rating: root.rating ?? undefined,
    featured_at:
      root.featuredAt !== null ? toISOString(root.featuredAt) : undefined,
    featured_post_ids: featuredPostIds.length > 0 ? featuredPostIds : undefined,
    featured_sort_at:
      featuredSortAt !== null ? toISOString(featuredSortAt) : undefined,
    pinned_at: root.pinnedAt !== null ? toISOString(root.pinnedAt) : undefined,
    root_aliases: rootAliases.length > 0 ? rootAliases : undefined,
    collections:
      rootCollectionEntries.length > 0
        ? collectionEntriesToRefs(rootCollectionEntries)
        : undefined,
    media: rootMediaList.length > 0 ? rootMediaList : undefined,
  };

  const rootBody = root.body ? postBodyToMarkdown(root.body, rootSlug) : "";
  files.push({
    path: `content/${rootSlug}/_index.md`,
    content: `${await formatFrontMatter(rootFrontMatter)}\n${rootBody}${rootBody.endsWith("\n") ? "" : "\n"}`,
  });

  // Emit media bytes under static/media/ for any media without a
  // reachable public URL. Media whose provider has a configured public
  // URL keeps `src` pointing at that absolute URL and skips inlining —
  // this avoids re-downloading every attachment when the site is going
  // to keep serving media from the existing CDN/proxy anyway.
  for (const { emission, media } of rootEmissions.map((e, i) => ({
    emission: e,
    media: rootMedia[i] as Media,
  }))) {
    if (emission.inlinePath) {
      const file = toStoredMediaFile(
        storage,
        media.storageKey,
        emission.inlinePath,
      );
      if (file) files.push(file);
    }
    if (emission.inlinePosterPath && media.posterKey) {
      const posterFile = toStoredMediaFile(
        storage,
        media.posterKey,
        emission.inlinePosterPath,
      );
      if (posterFile) files.push(posterFile);
    }
  }

  // Replies as nested leaf bundles, in Thread order.
  for (const [replyIndex, reply] of threadReplies.entries()) {
    const replySlug = slugMap.get(reply.id) ?? reply.slug;
    const replyMedia = mediaByPost.get(reply.id) ?? [];
    const replyEmissions = replyMedia.map((m) =>
      buildMediaEmission(m, siteConfig, bundleMedia),
    );
    const replyMediaList = replyEmissions.map((e) => e.entry);
    const replyFrontMatter: HugoFrontMatter = {
      id: reply.id,
      title: reply.format !== "quote" ? (reply.title ?? undefined) : undefined,
      date:
        reply.publishedAt !== null
          ? toISOString(reply.publishedAt)
          : toISOString(reply.createdAt),
      created:
        reply.publishedAt !== null && reply.createdAt !== reply.publishedAt
          ? toISOString(reply.createdAt)
          : undefined,
      updated:
        reply.updatedAt && reply.updatedAt !== reply.publishedAt
          ? toISOString(reply.updatedAt)
          : undefined,
      slug: replySlug,
      type: "post",
      weight: replyIndex + 1,
      draft:
        reply.status === "draft" || reply.visibility === "private"
          ? true
          : undefined,
      build: { render: "never", list: "local" },
      format: reply.format,
      status: reply.status,
      visibility: reply.visibility,
      summary_text: getArchiveSummaryText(reply) ?? undefined,
      truncated: isPostTruncated(reply) || undefined,
      link_url: reply.format === "link" && reply.url ? reply.url : undefined,
      source_name:
        reply.format === "quote" && reply.title ? reply.title : undefined,
      source_url: reply.format === "quote" && reply.url ? reply.url : undefined,
      quote_text: reply.quoteText ?? undefined,
      rating: reply.rating ?? undefined,
      quiet_reply: reply.quietReply ? true : undefined,
      featured_at:
        reply.featuredAt !== null ? toISOString(reply.featuredAt) : undefined,
      pinned_at:
        reply.pinnedAt !== null ? toISOString(reply.pinnedAt) : undefined,
      media: replyMediaList.length > 0 ? replyMediaList : undefined,
    };

    const replyBody = reply.body
      ? postBodyToMarkdown(reply.body, replySlug)
      : "";
    files.push({
      path: `content/${rootSlug}/${replySlug}/index.md`,
      content: `${await formatFrontMatter(replyFrontMatter)}\n${replyBody}${replyBody.endsWith("\n") ? "" : "\n"}`,
    });

    for (const { emission, media } of replyEmissions.map((e, i) => ({
      emission: e,
      media: replyMedia[i] as Media,
    }))) {
      if (emission.inlinePath) {
        const file = toStoredMediaFile(
          storage,
          media.storageKey,
          emission.inlinePath,
        );
        if (file) files.push(file);
      }
      if (emission.inlinePosterPath && media.posterKey) {
        const posterFile = toStoredMediaFile(
          storage,
          media.posterKey,
          emission.inlinePosterPath,
        );
        if (posterFile) files.push(posterFile);
      }
    }
  }

  return files;
}

/**
 * Name a media object for the archive to bundle as `static/media/…`. Its
 * bytes are read when the archive is written. Null when the export has no
 * storage, in which case the front matter entry still points at the file and
 * the CLI's pull-media step can fill it in.
 */
function toStoredMediaFile(
  storage: StorageDriver | null,
  storageKey: string,
  bundlePath: string,
): ExportStoredFile | null {
  return storage ? { path: bundlePath, storageKey } : null;
}

// ---------------------------------------------------------------------------
// Section + landing pages
// ---------------------------------------------------------------------------

async function buildHomeSection(siteConfig: SiteConfig): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: siteConfig.siteName,
    type: "home",
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

async function buildCollectionsSection(): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: "Collections",
    type: "collections",
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

async function buildArchiveSection(rssFeedsEnabled: boolean): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: "Archive",
    type: "archive",
    // Opt into Atom output at /archive/index.xml.
    outputs: rssFeedsEnabled ? ["html", "rss"] : ["html"],
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

async function buildFeaturedSection(rssFeedsEnabled: boolean): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: "Featured",
    type: "featured",
    // Opt into Atom output at /featured/index.xml.
    outputs: rssFeedsEnabled ? ["html", "rss"] : ["html"],
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

async function buildCollectionSection(
  collection: Collection,
  slug: string,
  entryCount: number,
  rssFeedsEnabled: boolean,
  aliases: string[],
): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: collection.title,
    slug,
    type: "collection",
    // Custom URLs for this Collection. Hugo writes a redirect page for each;
    // an import registers them again.
    aliases: aliases.length > 0 ? aliases : undefined,
    description: collection.description ?? undefined,
    sort_order: collection.sortOrder,
    entry_count: entryCount,
    // Opt into Atom output at /{slug}/index.xml.
    outputs: rssFeedsEnabled ? ["html", "rss"] : ["html"],
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

/**
 * A smart collection's conditions as its section page carries them: the
 * stored selection, with the collection named by slug rather than ID so an
 * import into another site can resolve it. Null when the collection it names
 * is gone.
 */
function toExportedSelection(
  selection: SmartCollection["selection"],
  collectionSlugs: ReadonlyMap<string, string>,
): HugoSmartCollectionSelection | null {
  const { collection, format, year, media, visibility, ...rest } = selection;
  const exported: HugoSmartCollectionSelection = { ...rest };
  if (collection !== undefined) {
    const slugs: string[] = [];
    for (const id of collection) {
      const slug = collectionSlugs.get(id);
      if (!slug) return null;
      slugs.push(slug);
    }
    if (slugs.length === 0) return null;
    exported.collection = slugs.length === 1 ? slugs[0] : slugs;
  }
  if (format !== undefined) {
    exported.format = typeof format === "string" ? format : [...format];
  }
  if (year !== undefined) {
    exported.year = typeof year === "number" ? year : [...year];
  }
  if (media !== undefined) {
    exported.media = typeof media === "string" ? media : [...media];
  }
  if (visibility !== undefined) {
    exported.visibility =
      typeof visibility === "string" ? visibility : [...visibility];
  }
  return exported;
}

async function buildSmartCollectionSection(
  smartCollection: SmartCollection,
  selection: HugoSmartCollectionSelection,
  rssFeedsEnabled: boolean,
): Promise<string> {
  const frontMatter: HugoFrontMatter = {
    title: smartCollection.title,
    slug: smartCollection.slug,
    type: "smart_collection",
    description: smartCollection.description ?? undefined,
    sort_order: smartCollection.sort,
    display_layout: smartCollection.layout ?? undefined,
    selection,
    // Opt into Atom output at /{slug}/index.xml.
    outputs: rssFeedsEnabled ? ["html", "rss"] : ["html"],
  };
  return `${await formatFrontMatter(frontMatter)}\n`;
}

// ---------------------------------------------------------------------------
// Summary extraction (kept from the previous exporter)
// ---------------------------------------------------------------------------

function normalizeArchiveText(text: string | null | undefined): string {
  return (text ?? "").replace(/\s+/g, " ").trim();
}

function getArchiveSummaryText(post: Post): string | null {
  // `summary_text` is a plain-text projection of the post's primary content,
  // used for `<meta name="description">`, `og:description`, and archive/card
  // fallbacks when the rendered body is empty. The candidate list differs
  // per format so the description reflects the right "primary content":
  //
  // - Quote: body (commentary) → quoteText. Quotes have no title, so we
  //   fall back to the quote itself to guarantee a meaningful description.
  // - Link: body only. Links have a title + domain; the URL is already
  //   serialized as `link_url` and rendered as a domain badge, so using
  //   it as `summary_text` would duplicate that information.
  // - Note: body only. If the body is empty, there's nothing to describe.
  //
  // Note: we re-derive the body text from `post.body` (TipTap JSON) rather
  // than reusing `post.bodyText`, because `bodyText` is written with
  // `includeLinkHrefs: true` for FTS search indexing — that pollutes the
  // stored text with trailing link URLs. Here we need clean prose.
  const cleanBodyText = post.body ? extractBodyText(post.body) : null;
  const candidates =
    post.format === "quote"
      ? [post.summary, cleanBodyText, post.quoteText]
      : [post.summary, cleanBodyText];

  for (const candidate of candidates) {
    const normalized = normalizeArchiveText(candidate);
    if (normalized) return normalized;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Collection metrics + directory items (kept from the previous exporter)
// ---------------------------------------------------------------------------

function formatCollectionActivityLabel(
  timestamp: number | undefined,
): string | null {
  if (typeof timestamp !== "number") {
    return null;
  }

  return formatRelativeAge(timestamp);
}

function formatCollectionActivityIso(
  timestamp: number | undefined,
): string | null {
  if (typeof timestamp !== "number") {
    return null;
  }

  return toISOString(timestamp);
}

/**
 * Group-aware sequence labels for the exported collection directory.
 *
 * Mirrors the main site's `computeSequenceLabels` in
 * `ui/shared/CollectionDirectory.tsx` so Hugo exports render the same numeric
 * indices (e.g. "00" "01" under the first divider, "10" "11" under the
 * second). Dividers themselves receive an empty string — their slot is
 * reserved so the returned array is index-aligned with the source list.
 */
function computeCollectionDirectorySequenceLabels(
  items: readonly ExportCollectionDirectorySourceItem[],
): string[] {
  const isContentItem = (item: ExportCollectionDirectorySourceItem) =>
    (item.type === "collection" && item.collection) ||
    (item.type === "link" && item.label && item.url);

  const groupSizes: number[] = [];
  let seenDivider = false;
  let ungroupedCount = 0;
  for (const item of items) {
    if (item.type === "divider") {
      seenDivider = true;
      groupSizes.push(0);
    } else if (isContentItem(item)) {
      if (seenDivider) {
        const lastGroupIndex = groupSizes.length - 1;
        const lastGroupSize = groupSizes[lastGroupIndex];
        if (lastGroupSize !== undefined) {
          groupSizes[lastGroupIndex] = lastGroupSize + 1;
        }
      } else {
        ungroupedCount += 1;
      }
    }
  }

  const hasGroups = groupSizes.length > 0;
  const maxGroupIndex = Math.max(0, groupSizes.length - 1);
  const groupWidth = hasGroups
    ? Math.max(1, maxGroupIndex.toString(36).length)
    : 0;
  const ungroupedItemWidth = Math.max(
    2,
    String(Math.max(0, ungroupedCount - 1)).length,
  );

  const labels: string[] = [];
  let groupIndex = -1;
  let itemIndex = 0;

  for (const item of items) {
    if (item.type === "divider") {
      groupIndex += 1;
      itemIndex = 0;
      labels.push("");
    } else if (isContentItem(item)) {
      if (hasGroups) {
        const g = Math.max(0, groupIndex)
          .toString(36)
          .padStart(groupWidth, "0");
        const i = itemIndex.toString(36);
        labels.push(g + i);
      } else {
        labels.push(String(itemIndex).padStart(ungroupedItemWidth, "0"));
      }
      itemIndex += 1;
    } else {
      labels.push("");
    }
  }

  return labels;
}

function buildExportedCollectionDirectoryItems(
  items: readonly ExportCollectionDirectorySourceItem[],
  collectionSlugMap: Map<string, string>,
  collectionMetrics: Map<string, ExportedCollectionMetrics>,
): ExportedCollectionDirectoryItem[] {
  const sequenceLabels = computeCollectionDirectorySequenceLabels(items);
  const exportedItems: ExportedCollectionDirectoryItem[] = [];

  items.forEach((item, index) => {
    if (item.type === "divider") {
      exportedItems.push({
        type: "divider",
        label: item.label ?? null,
      });
      return;
    }

    if (item.type === "link") {
      if (!item.label || !item.url) {
        return;
      }

      const description = item.description?.trim();
      exportedItems.push({
        type: "link",
        sequence: sequenceLabels[index] ?? "",
        label: item.label,
        url: item.url,
        description: description || null,
        descriptionHtml: description
          ? renderMarkdown(description, {
              namespace: `collection-directory-link-${sequenceLabels[index] ?? index}`,
            })
          : null,
      });
      return;
    }

    if (item.type === "smart_collection") {
      const smartCollection = item.smartCollection;
      if (!smartCollection?.slug) return;
      const smartDescription = smartCollection.description?.trim();
      exportedItems.push({
        type: "smart_collection",
        sequence: sequenceLabels[index] ?? "",
        slug: smartCollection.slug,
        title: smartCollection.title || smartCollection.slug,
        descriptionHtml: smartDescription
          ? renderMarkdown(smartDescription, {
              namespace: `smart-collection-${smartCollection.slug}`,
            })
          : null,
        entryCount: smartCollection.threadCount,
        recentActivityLabel: formatCollectionActivityLabel(
          smartCollection.recentActivityAt,
        ),
        recentActivityIso: formatCollectionActivityIso(
          smartCollection.recentActivityAt,
        ),
      });
      return;
    }

    const collection = item.collection;
    if (!collection?.id) {
      return;
    }

    const slug = collectionSlugMap.get(collection.id) ?? collection.slug;
    if (!slug) {
      return;
    }
    const metrics = collectionMetrics.get(collection.id);
    const activityTimestamp =
      metrics?.recentActivityAt ?? collection.recentActivityAt;

    const collectionDescription = collection.description?.trim();
    exportedItems.push({
      type: "collection",
      sequence: sequenceLabels[index] ?? "",
      slug,
      title: collection.title || slug,
      descriptionHtml: collectionDescription
        ? renderMarkdown(collectionDescription, { namespace: collection.id })
        : null,
      entryCount:
        metrics?.threadCount ??
        (typeof collection.threadCount === "number"
          ? collection.threadCount
          : undefined),
      recentActivityLabel: formatCollectionActivityLabel(activityTimestamp),
      recentActivityIso: formatCollectionActivityIso(activityTimestamp),
    });
  });

  return exportedItems;
}

function buildExportedCollectionMetrics(
  collections: readonly Collection[],
  posts: readonly Post[],
  collectionsByThread: ReadonlyMap<string, readonly Collection[]>,
): Map<string, ExportedCollectionMetrics> {
  const metrics = new Map<string, ExportedCollectionMetrics>();

  for (const collection of collections) {
    metrics.set(collection.id, {
      threadCount: 0,
      recentActivityAt: collection.updatedAt,
    });
  }

  for (const post of posts) {
    // Drafts and private posts won't reach Hugo, and Unlisted ones are in no
    // list, so none of them counts toward a collection's directory entry.
    if (post.status === "draft" || !isListedForReader(post.visibility)) {
      continue;
    }
    // Replies roll up into their thread root for directory metrics.
    if (post.replyToId !== null) {
      continue;
    }

    const activityAt = getRootActivityAt(post);
    const threadCollections = collectionsByThread.get(post.id) ?? [];

    for (const collection of threadCollections) {
      const current = metrics.get(collection.id);
      if (!current) {
        continue;
      }

      if (current.threadCount === 0) {
        current.recentActivityAt = activityAt;
      } else {
        current.recentActivityAt = Math.max(
          current.recentActivityAt,
          activityAt,
        );
      }
      current.threadCount += 1;
    }
  }

  return metrics;
}

// ---------------------------------------------------------------------------
// Nav item resolution
// ---------------------------------------------------------------------------

/**
 * Label to bake into the static site.
 *
 * Mirrors `getNavItemDisplayLabel`: a stored label is the author's own words
 * and wins, an empty one means the item follows what it points at. The export
 * has no i18n runtime, so built-in destinations fall back to their English
 * default rather than a translated one.
 */
function resolveNavItemLabel(item: SiteConfig["navItems"][number]): string {
  if (item.label) return item.label;
  if (item.systemKey) {
    const definition = SYSTEM_NAV_KEYS[item.systemKey as SystemNavKey];
    if (definition) return definition.defaultLabel;
  }
  return item.targetTitle?.trim() || item.label;
}

/**
 * Resolve a nav item's final href for the Hugo export.
 *
 * Mirrors the runtime logic in `lib/view.ts:toNavItemView`. System URLs
 * stored in the DB are canonicalized during export so stale DB values do not
 * leak into the static site's navigation.
 *
 * The "rss" system nav item points at whichever Atom feed the site has
 * configured as its main feed: `mainRssFeed === "featured"` → the featured
 * section feed at `/featured/index.xml`, otherwise the home feed at
 * `/index.xml` (which mirrors the homepage's "latest" timeline).
 */
function resolveNavItemUrl(
  item: SiteConfig["navItems"][number],
  mainRssFeed: string,
): string {
  if (item.systemKey === "latest") {
    return "/";
  }
  if (item.systemKey === "featured") {
    return "/featured/";
  }
  if (item.systemKey === "collections") return "/collections/";
  if (item.systemKey === "archive") return "/archive/";
  // `subscribe` addresses a Jant route, and the exported site has no page at
  // it. Rather than exporting a nav entry that 404s, it resolves to the feed
  // that page would have recommended — the same file `rss` points at.
  if (item.systemKey === "rss" || item.systemKey === "subscribe") {
    return mainRssFeed === "featured" ? "/featured/index.xml" : "/index.xml";
  }
  return item.url;
}

// ---------------------------------------------------------------------------
// hugo.toml + data TOMLs
// ---------------------------------------------------------------------------

/** Escape a string for use inside a TOML double-quoted value. */
function escapeTomlString(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function buildHugoToml(config: SiteConfig): string {
  const baseUrl = (config.siteUrl || "https://example.com").replace(/\/+$/, "");
  // Hugo requires language codes to be all lowercase (it rejects the BCP-47
  // casing `zh-Hant` / `zh-Hans` with "must be all lower case and no spaces").
  const language = config.siteLanguage.toLowerCase();
  const parts: string[] = [
    `baseURL = "${escapeTomlString(baseUrl)}/"`,
    `title = "${escapeTomlString(config.siteName)}"`,
    `languageCode = "${escapeTomlString(language)}"`,
    `defaultContentLanguage = "${escapeTomlString(language)}"`,
    'theme = "jant"',
    // No site-level `paginate` / `[pagination] pagerSize`: every paginated
    // template calls `.Paginate` with an explicit page size taken from
    // `params.page_size` / `params.archive_page_size`, so a site-level value
    // would never be read. `paginate` was also deprecated in Hugo v0.128.0
    // and has since been removed, so emitting it fails the build outright on
    // any version that only knows `[pagination] pagerSize`.
    "enableRobotsTXT = true",
    // Disable Hugo's built-in taxonomies — jant has no tags or categories
    // and the default empty /tags/ and /categories/ pages are noise. This
    // must stay at the root (before any `[table]` header) so TOML doesn't
    // nest it under the previous table.
    "disableKinds = ['taxonomy', 'term']",
    "",
    "[permalinks]",
    '  post = "/:slug/"',
    "",
    "[markup]",
    "  [markup.goldmark]",
    "    [markup.goldmark.renderer]",
    "      unsafe = true",
    "    [markup.goldmark.extensions.extras.mark]",
    "      enable = true",
    "",
    // Emit an Atom 2005 feed at the site root (/index.xml). Per-section
    // feeds (featured, archive, each collection) are opted in via each
    // section's front matter `outputs: ["html", "rss"]` — enabling RSS on
    // `section` globally here would also create a feed at every root post's
    // URL, since root posts are themselves branch bundles / sections.
    // Override the built-in RSS output format to emit Atom instead of
    // RSS 2.0 so the wire format mirrors the main site's `lib/feed.ts`.
    "[outputs]",
    `  home = ["html"${config.rssFeedsEnabled ? ', "rss"' : ""}]`,
    // Hugo's default for sections is ["html", "rss"] — without overriding
    // it here every root post (which is a section) would get its own
    // /{slug}/index.xml. Turn sections off by default and re-enable RSS
    // on just featured, archive, and each collection via per-section
    // front matter `outputs: ["html", "rss"]`.
    '  section = ["html"]',
    "",
    "[outputFormats]",
    "  [outputFormats.RSS]",
    '    mediaType = "application/atom+xml"',
    '    baseName = "index"',
    // Use text/template (not html/template) so Hugo doesn't HTML-escape
    // the XML prologue, CDATA markers, or tag literals. Every dynamic
    // value inside the template passes through `transform.XMLEscape`.
    "    isPlainText = true",
    '    rel = "alternate"',
    "",
    "[mediaTypes]",
    '  [mediaTypes."application/atom+xml"]',
    '    suffixes = ["xml"]',
    "",
    "[params]",
    `  description = "${escapeTomlString(config.siteDescription)}"`,
    `  main_rss_feed = "${escapeTomlString(config.mainRssFeed)}"`,
    `  archive_default_layout = "${escapeTomlString(config.archiveDefaultLayout)}"`,
    `  public_api_enabled = ${config.publicApiEnabled}`,
    `  rss_feeds_enabled = ${config.rssFeedsEnabled}`,
    `  show_jant_branding_on_home = ${config.showJantBrandingOnHome}`,
    `  show_header_avatar = ${config.showHeaderAvatar}`,
    `  noindex = ${config.noindex}`,
    `  theme_id = "${escapeTomlString(config.themeId)}"`,
    `  default_theme_id = "${escapeTomlString(config.defaultThemeId)}"`,
    `  font_theme_id = "${escapeTomlString(config.fontThemeId)}"`,
    `  theme_mode = "${escapeTomlString(config.themeMode)}"`,
    `  page_size = ${config.pageSize}`,
    `  archive_page_size = ${config.archivePageSize}`,
    `  rss_feed_limit = ${config.rssFeedLimit}`,
  ];
  if (config.siteAvatarUrl) {
    parts.push(
      `  site_avatar_url = "${escapeTomlString(config.siteAvatarUrl)}"`,
    );
  }
  if (config.faviconVersion) {
    parts.push(
      `  favicon_version = "${escapeTomlString(config.faviconVersion)}"`,
    );
  }

  return `${parts.join("\n")}\n`;
}

/** What `data/jant.toml` needs to name nav targets and standalone URLs. */
interface JantDataTargets {
  postSlugs: ReadonlyMap<string, string>;
  collectionSlugs: ReadonlyMap<string, string>;
  smartCollectionSlugs: ReadonlyMap<string, string>;
  standalonePaths: readonly PathRecord[];
}

/** The key and slug `data/jant.toml` names a nav item's target by. */
function resolveNavItemTarget(
  item: SiteConfig["navItems"][number],
  targets: JantDataTargets,
): { key: string; slug: string } | null {
  const slug =
    item.type === "collection" && item.collectionId
      ? targets.collectionSlugs.get(item.collectionId)
      : item.type === "smart_collection" && item.smartCollectionId
        ? targets.smartCollectionSlugs.get(item.smartCollectionId)
        : item.type === "page" && item.postId
          ? targets.postSlugs.get(item.postId)
          : undefined;
  if (!slug) return null;
  const key =
    item.type === "collection"
      ? "collection_slug"
      : item.type === "smart_collection"
        ? "smart_collection_slug"
        : "post_slug";
  return { key, slug };
}

function buildJantDataToml(
  config: SiteConfig,
  iconAssets: SiteIconAssets,
  directoryItems: readonly ExportedCollectionDirectoryItem[],
  targets: JantDataTargets,
): string {
  const footerHtml = config.siteFooter
    ? renderMarkdown(config.siteFooter, { namespace: "site-footer" })
    : "";
  const parts: string[] = [
    'format = "jant-site"',
    `version = ${SITE_EXPORT_FORMAT_VERSION}`,
    `generated_at = "${escapeTomlString(toISOString(Math.floor(Date.now() / 1000)))}"`,
    `site_name = "${escapeTomlString(config.siteName)}"`,
    `site_description = "${escapeTomlString(config.siteDescription)}"`,
    `site_language = "${escapeTomlString(config.siteLanguage)}"`,
    `multilingual_enabled = ${config.multilingualEnabled}`,
    `additional_languages = "${escapeTomlString(config.additionalLanguages.join(","))}"`,
    `main_rss_feed = "${escapeTomlString(config.mainRssFeed)}"`,
    `time_zone = "${escapeTomlString(config.timeZone)}"`,
    `archive_default_layout = "${escapeTomlString(config.archiveDefaultLayout)}"`,
    `public_api_enabled = ${config.publicApiEnabled}`,
    `rss_feeds_enabled = ${config.rssFeedsEnabled}`,
    `show_jant_branding_on_home = ${config.showJantBrandingOnHome}`,
    `show_header_avatar = ${config.showHeaderAvatar}`,
    `nav_more_label = "${escapeTomlString(config.navMoreLabel)}"`,
    `noindex = ${config.noindex}`,
    `site_avatar_mode = "${config.siteAvatarUrl ? "custom" : "none"}"`,
    `favicon_mode = "${iconAssets.faviconMode}"`,
    `apple_touch_mode = "${iconAssets.appleTouchMode}"`,
    `theme_id = "${escapeTomlString(config.themeId)}"`,
    `default_theme_id = "${escapeTomlString(config.defaultThemeId)}"`,
    `font_theme_id = "${escapeTomlString(config.fontThemeId)}"`,
    `theme_mode = "${escapeTomlString(config.themeMode)}"`,
    `page_size = ${config.pageSize}`,
    `archive_page_size = ${config.archivePageSize}`,
    `rss_feed_limit = ${config.rssFeedLimit}`,
    'favicon_path = "/favicon.ico"',
    'apple_touch_icon_path = "/apple-touch-icon.png"',
  ];
  if (config.siteAvatarUrl) {
    parts.push(`site_avatar_url = "${escapeTomlString(config.siteAvatarUrl)}"`);
  }
  if (config.faviconVersion) {
    parts.push(
      `favicon_version = "${escapeTomlString(config.faviconVersion)}"`,
    );
  }
  if (footerHtml) {
    parts.push(`site_footer_html = "${escapeTomlString(footerHtml)}"`);
  }
  if (config.siteFooter) {
    parts.push(
      `site_footer_markdown = "${escapeTomlString(config.siteFooter)}"`,
    );
  }

  for (const item of config.navItems) {
    // `settings` has no page in the static site; the theme skips it, and the
    // entry stays so an import back into Jant keeps it. Both feed entries
    // resolve to a feed file, so with feeds off both would export a link to
    // something that was never written.
    if (
      !config.rssFeedsEnabled &&
      item.type === "system" &&
      isFeedNavKey(item.systemKey)
    ) {
      continue;
    }
    parts.push("");
    parts.push("[[nav]]");
    parts.push(`type = "${escapeTomlString(item.type)}"`);
    parts.push(`label = "${escapeTomlString(resolveNavItemLabel(item))}"`);
    parts.push(
      `url = "${escapeTomlString(resolveNavItemUrl(item, config.mainRssFeed))}"`,
    );
    parts.push(`system_key = "${escapeTomlString(item.systemKey ?? "")}"`);
    parts.push(`placement = "${escapeTomlString(item.placement ?? "header")}"`);
    // `label` above is what the theme shows. The author's own wording, when
    // there is one, and the target by slug are what an import restores.
    if (item.label) {
      parts.push(`custom_label = "${escapeTomlString(item.label)}"`);
    }
    const target = resolveNavItemTarget(item, targets);
    if (target) {
      parts.push(`${target.key} = "${escapeTomlString(target.slug)}"`);
    }
  }

  for (const item of directoryItems) {
    parts.push("");
    parts.push("[[directory]]");
    parts.push(`type = "${escapeTomlString(item.type)}"`);
    if (item.type === "collection" || item.type === "smart_collection") {
      parts.push(`sequence = "${escapeTomlString(item.sequence)}"`);
      parts.push(`slug = "${escapeTomlString(item.slug)}"`);
      parts.push(`title = "${escapeTomlString(item.title)}"`);
      if (item.descriptionHtml) {
        parts.push(
          `description_html = "${escapeTomlString(item.descriptionHtml)}"`,
        );
      }
      if (typeof item.entryCount === "number") {
        parts.push(`entry_count = ${item.entryCount}`);
      }
      if (item.recentActivityLabel) {
        parts.push(
          `recent_activity_label = "${escapeTomlString(item.recentActivityLabel)}"`,
        );
      }
      if (item.recentActivityIso) {
        parts.push(
          `recent_activity_iso = "${escapeTomlString(item.recentActivityIso)}"`,
        );
      }
    } else if (item.type === "divider") {
      if (item.label !== null) {
        parts.push(`label = "${escapeTomlString(item.label)}"`);
      }
    } else {
      parts.push(`sequence = "${escapeTomlString(item.sequence)}"`);
      parts.push(`label = "${escapeTomlString(item.label)}"`);
      parts.push(`url = "${escapeTomlString(item.url)}"`);
      if (item.description) {
        parts.push(`description = "${escapeTomlString(item.description)}"`);
      }
      if (item.descriptionHtml) {
        parts.push(
          `description_html = "${escapeTomlString(item.descriptionHtml)}"`,
        );
      }
    }
  }

  // Custom URLs that name no post or collection. Post aliases travel in each
  // root's `aliases:`; these would otherwise not travel at all.
  for (const record of targets.standalonePaths) {
    parts.push("");
    parts.push("[[custom_url]]");
    // Every path in an export starts with a slash, as the API gives them.
    parts.push(`path = "/${escapeTomlString(record.path)}"`);
    parts.push(`kind = "${escapeTomlString(record.kind)}"`);
    if (record.kind === "redirect" && record.redirectToPath) {
      parts.push(
        `to = "${escapeTomlString(redirectTargetHref(record.redirectToPath))}"`,
      );
      parts.push(`status = ${record.redirectType ?? 301}`);
    }
    if (record.kind === "archive" && record.archiveQuery) {
      parts.push(`archive_query = "${escapeTomlString(record.archiveQuery)}"`);
    }
  }

  return `${parts.join("\n")}\n`;
}

/**
 * The author's redirects as `_redirects` rules, or null when there are none.
 *
 * @param standalonePaths - Custom URLs that name no post or collection
 * @returns The `_redirects` section
 * @example
 * buildCustomUrlRedirects([redirectFromAtomXml]); // "# Redirects...\n/atom.xml  /feed  301\n"
 */
function buildCustomUrlRedirects(
  standalonePaths: readonly PathRecord[],
): string | null {
  const rules = standalonePaths
    .filter((record) => record.kind === "redirect" && record.redirectToPath)
    .map(
      (record) =>
        [
          // Hosts match rules against the pathname as a request carries it.
          encodeNonAscii(`/${record.path}`),
          encodeNonAscii(redirectTargetHref(record.redirectToPath as string)),
          record.redirectType ?? 301,
        ] as const,
    );
  if (rules.length === 0) return null;

  const width = Math.max(...rules.map(([from]) => from.length));
  return `# Redirects set up under Settings → Custom URLs on the live site.

${rules.map(([from, to, status]) => `${from.padEnd(width)}  ${to}  ${status}`).join("\n")}
`;
}

// ---------------------------------------------------------------------------
// README + .gitignore + _redirects + wrangler.jsonc
// ---------------------------------------------------------------------------

/** Repo-relative path of the Cloudflare Workers deploy config. */
export const WRANGLER_CONFIG_PATH = "wrangler.jsonc";

/**
 * Normalize a string into a name Cloudflare accepts for a Worker: lowercase
 * letters, digits, and hyphens, at most 63 characters.
 */
function toWorkerName(raw: string): string {
  return (
    raw
      .toLowerCase()
      .replace(/[^a-z0-9-]+/g, "-")
      // 63 characters is Cloudflare's limit; trimming hyphens comes after the
      // cut so a truncated name cannot end on one.
      .slice(0, 63)
      .replace(/^-+|-+$/g, "")
  );
}

/**
 * Pick the Worker name for `wrangler.jsonc`.
 *
 * Cloudflare requires this name to match the Worker in the dashboard, and its
 * repository-import flow names a new Worker after the repository — so the
 * repository name is the one value that lines up without the user editing
 * anything. An export with no repository behind it (a ZIP, or
 * `site export` into a directory) uses the repository name the GitHub Sync
 * settings page prefills for this site, so pushing the export to a repository
 * created with that default still matches.
 *
 * @param repoName - The destination repository's name, without the owner.
 * @param siteUrl - The exported site's URL, used when there is no repository.
 * @returns A name Cloudflare accepts.
 * @example
 * deriveWorkerName("owenyoung-blog", "https://notes.example.com"); // "owenyoung-blog"
 * deriveWorkerName(null, "https://notes.example.com"); // "notes-jant-sync"
 */
export function deriveWorkerName(
  repoName: string | null | undefined,
  siteUrl: string,
): string {
  return (
    toWorkerName(repoName ?? "") || toWorkerName(suggestSyncRepoName(siteUrl))
  );
}

/**
 * Build the Cloudflare Workers deploy config for the exported site.
 *
 * Workers Builds has no "build output directory" field — that one belongs to
 * Pages — so `public/` can only be declared here. Without this file the
 * dashboard's default deploy command (`npx wrangler deploy`) fails on a repo
 * that has no Worker name to deploy under.
 *
 * `build.command` is here because nothing else runs Hugo. Workers Builds
 * detects frameworks from a `package.json`, which a Hugo site does not have,
 * so importing this repository leaves the build command empty and the deploy
 * fails on a `public/` that was never generated. Wrangler runs a custom build
 * before deploying, assets-only Workers included, which makes
 * `npx wrangler deploy` self-sufficient — on Cloudflare's image, on any CI,
 * and in a local checkout. Cloudflare's image ships Hugo extended, so the
 * command needs no install step; anyone who does fill in a dashboard build
 * command should leave it empty here to keep Hugo from running twice.
 *
 * Deliberately absent:
 * - `main`: a site with only static assets is a valid assets-only Worker.
 * - `not_found_handling`: the theme emits no `404.html` to point it at.
 *
 * @param config - The exported site's configuration.
 * @param repoName - The destination repository's name, when there is one.
 * @returns The contents of `wrangler.jsonc`.
 * @example
 * buildWranglerConfig(config, "my-blog"); // '{\n  // Cloudflare Workers …'
 */
function buildWranglerConfig(
  config: SiteConfig,
  repoName: string | null | undefined,
): string {
  const name = deriveWorkerName(repoName, config.siteUrl);
  // `compatibility_date` pins the Workers runtime behavior to what shipped on
  // the day this export was generated, which is what a new Worker wants.
  const compatibilityDate = new Date().toISOString().slice(0, 10);
  return `{
  // Cloudflare Workers deploy config for the built site.
  //
  // "name" must match the Worker's name in the Cloudflare dashboard: Workers
  // Builds fails the build when they differ, and a deploy run by hand under
  // another name goes to another Worker. A Worker imported from a repository
  // is named after the repository, so Jant uses the repository name when it
  // knows it, and otherwise the name GitHub Sync suggests for this site's
  // repository.
  //
  // Jant writes this file once and never overwrites it, so your edits stay.
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": ${JSON.stringify(name)},
  "compatibility_date": ${JSON.stringify(compatibilityDate)},
  // Wrangler runs this before it uploads, so "npx wrangler deploy" builds the
  // site first. Leave the build command in the Cloudflare dashboard empty, or
  // Hugo runs twice.
  "build": {
    "command": "hugo --gc --minify"
  },
  "assets": {
    "directory": "./public"
  }
}
`;
}

/**
 * Build the `static/_redirects` file that keeps existing feed subscribers
 * working after the site moves to this export.
 *
 * Jant serves its feeds under `/feed` (`/feed`, `/latest/feed`,
 * `/featured/feed`, `/archive/feed`, `/{collection}/feed`); Hugo serves the
 * same documents as `index.xml` inside each section. The two namespaces do
 * not overlap, so every subscriber's saved address 404s the moment the
 * exported site goes up.
 *
 * Hugo's `aliases:` mechanism cannot cover this the way it covers post URLs:
 * an alias page is a meta-refresh plus a script, and feed readers fetch and
 * parse XML without running either. Only an HTTP redirect reaches them, which
 * is host configuration rather than Hugo output — so the export emits the one
 * format two common static hosts read verbatim (Cloudflare Pages and Netlify).
 * Hosts that do not read `_redirects` ignore the file; the README carries the
 * rule for them to translate.
 *
 * @param mainRssFeed - The site's main feed setting, "latest" or "featured".
 * @param hasFeaturedSection - Whether the export emitted a featured section.
 *   It is skipped when a post or collection already owns the `featured` slug,
 *   and pointing a redirect at a feed that was never built would turn a live
 *   subscription into a 404 rather than leaving it merely stale.
 * @returns The `_redirects` file body.
 * @example
 * buildFeedRedirects("latest", true); // "# ...\n/feed  /index.xml  301\n..."
 */
function buildFeedRedirects(
  mainRssFeed: string,
  hasFeaturedSection: boolean,
): string {
  const LATEST = "/index.xml";
  const FEATURED = "/featured/index.xml";
  // `/feed` follows the site's main-feed setting, mirroring `renderMainFeed`.
  // Without a featured section there is nothing to point it at, so it falls
  // back to the latest feed: a wider feed than the reader subscribed to, but
  // a live one.
  const main =
    mainRssFeed === "featured" && hasFeaturedSection ? FEATURED : LATEST;
  const featured = hasFeaturedSection ? FEATURED : LATEST;

  const rules: [string, string][] = [
    ["/feed", main],
    ["/latest/feed", LATEST],
    ["/featured/feed", featured],
    ["/archive/feed", "/archive/index.xml"],
  ];
  const legacy: [string, string][] = [
    ["/feed/latest", LATEST],
    ["/feed/all", LATEST],
    ["/feed/featured", featured],
    ["/feed/atom.xml", main],
    ["/feed/latest/atom.xml", LATEST],
    ["/feed/all/atom.xml", LATEST],
    ["/feed/featured/atom.xml", featured],
  ];

  // The format only needs whitespace between the columns; padding to the
  // widest source path keeps the file readable for whoever has to translate
  // it into another host's redirect syntax.
  const width = Math.max(
    ...[...rules, ...legacy].map(([from]) => from.length),
    "/:slug/feed".length,
  );
  const line = ([from, to]: [string, string]) =>
    `${from.padEnd(width)}  ${to}  301`;

  return `# Feed addresses moved in this export.
#
# Jant served its feeds under /feed; Hugo serves them as index.xml inside each
# section. Cloudflare Pages and Netlify read this file and issue the redirects
# below, so readers who subscribed to the old addresses keep receiving posts.
# Other hosts ignore this file — see README.md for the same rules to translate
# into your host's configuration.

${rules.map(line).join("\n")}

# Aliases the live site answered with a 308. They would die at the same moment.
${legacy.map(line).join("\n")}

# Collection feeds, by slug. Collections are the only root-level sections that
# emit Atom, so any other slug 404s here exactly as it did on the live site.
${line(["/:slug/feed", "/:slug/index.xml"])}
`;
}

function buildGitignore(): string {
  return `# Hugo build output
public/
resources/
.hugo_build.lock

# OS
.DS_Store
Thumbs.db

# Editors
.vscode/
.idea/
*.swp
`;
}

/**
 * Render a two-column Markdown table with padded cells.
 *
 * The values differ per site, so building the rows by hand would leave the
 * committed README ragged for some exports and aligned for others.
 *
 * @param headers - The two column headers.
 * @param rows - Cell pairs; each cell is wrapped in backticks.
 * @returns The table as Markdown, without a trailing newline.
 * @example
 * renderMarkdownTable(["Jant", "This export"], [["/feed", "/index.xml"]]);
 */
/**
 * Convert a stored post body to the export's Markdown, naming the post when
 * it can't be converted. An export that dropped the body would read as a
 * complete archive and restore as an empty post.
 *
 * @param body - Stored TipTap JSON
 * @param slug - The post's slug, for the error
 * @returns The body as Markdown
 * @throws {Error} When the stored body isn't a TipTap document
 * @example
 * postBodyToMarkdown('{"type":"doc","content":[]}', "hello"); // ""
 */
function postBodyToMarkdown(body: string, slug: string): string {
  try {
    return tiptapJsonToMarkdown(body);
  } catch (error) {
    throw new Error(
      `Couldn't convert the body of /${slug} to Markdown: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

function renderMarkdownTable(
  headers: [string, string],
  rows: [string, string][],
): string {
  const cells = rows.map(
    ([from, to]) => [`\`${from}\``, `\`${to}\``] as [string, string],
  );
  const widths: [number, number] = [
    Math.max(headers[0].length, ...cells.map((r) => r[0].length)),
    Math.max(headers[1].length, ...cells.map((r) => r[1].length)),
  ];
  const line = (a: string, b: string) =>
    `| ${a.padEnd(widths[0])} | ${b.padEnd(widths[1])} |`;
  return [
    line(headers[0], headers[1]),
    `| ${"-".repeat(widths[0])} | ${"-".repeat(widths[1])} |`,
    ...cells.map((r) => line(r[0], r[1])),
  ].join("\n");
}

/**
 * Build the export's README.
 *
 * @param config - The exported site's configuration.
 * @param hasFeaturedSection - Whether a featured section was emitted, which
 *   decides where the feed redirects point.
 * @returns Markdown for `README.md` at the root of the export.
 * @example
 * buildReadme(config, true); // "# My Site — Hugo Export\n..."
 */
function buildReadme(config: SiteConfig, hasFeaturedSection: boolean): string {
  const siteName = config.siteName;
  const featuredFeed = hasFeaturedSection
    ? "/featured/index.xml"
    : "/index.xml";
  const mainFeed =
    config.mainRssFeed === "featured" ? featuredFeed : "/index.xml";
  // Nothing to say about feeds on a site that publishes none, and no
  // `_redirects` file was written for it either.
  const staticListing = config.rssFeedsEnabled
    ? "\n  _redirects              — Feed redirects (see Feeds above)"
    : "";
  // The Notes list below says post URLs survive the move. Left alone, that
  // reads as a promise about every URL, and feed addresses are the exception.
  const feedNote = config.rssFeedsEnabled
    ? "\n- Feed addresses are the exception: they move to `index.xml` and stay reachable only through `static/_redirects`. See [Feeds](#feeds)."
    : "";
  // Same reason: without feeds there is no `static/_redirects` to explain.
  const redirectsNote = config.rssFeedsEnabled
    ? "`static/_redirects` needs no configuration here. Hugo copies it to `public/_redirects` and Workers applies the rules as published.\n\n"
    : "";
  // Nothing to say about feeds on a site that publishes none, and no
  // `_redirects` file was written for it either.
  const feedRows: [string, string][] = [
    ["/feed", mainFeed],
    ["/latest/feed", "/index.xml"],
    ["/featured/feed", featuredFeed],
    ["/archive/feed", "/archive/index.xml"],
    ["/{collection}/feed", "/{collection}/index.xml"],
  ];
  const feedTable = renderMarkdownTable(["Jant", "This export"], feedRows);
  const feedsSection = config.rssFeedsEnabled
    ? `## Feeds

The feed addresses changed. Jant served them under \`/feed\`; Hugo serves them as \`index.xml\` inside each section:

${feedTable}

A reader who is already subscribed holds one of the old addresses, and a feed reader that gets a 404 stops delivering posts. \`static/_redirects\` maps every old address to its new one with a 301. Cloudflare Pages and Netlify read that file as published; on any other host, translate its rules into that host's redirect configuration before you point the domain here.

Hugo's \`aliases:\` cannot cover this. An alias page redirects with a meta refresh and a script, and feed readers fetch XML without running either — only an HTTP redirect reaches them.

Feed entries keep the IDs Jant gave them, so feed readers don't show old posts again. Each root post stores its ID in \`feed_id\`: the post's address on Jant, which is not its page URL here. Don't change \`feed_id\`, or feed readers show that post again. A post you add here without one uses its page URL.

The **Subscribe** entry in the site navigation points at \`${mainFeed}\`. The exported site has no \`/subscribe\` page; that page belongs to the Jant runtime.

`
    : "";
  return `# ${siteName} — Hugo Export

This is a static site exported from [Jant](https://github.com/jant-me/jant), ready to build with [Hugo](https://gohugo.io/).

## Install Hugo

This export targets Hugo **extended 0.147.7+**.

**macOS (Homebrew):**

\`\`\`sh
brew install hugo
\`\`\`

**Windows (Scoop):**

\`\`\`sh
scoop install hugo-extended
\`\`\`

**Linux:**

Download the extended build from <https://github.com/gohugoio/hugo/releases>.

See the [Hugo installation docs](https://gohugo.io/installation/) for more options.

## Quick start

Preview locally:

\`\`\`sh
hugo serve
\`\`\`

Then open <http://localhost:1313> in your browser.

Build the site for deployment:

\`\`\`sh
hugo --minify
\`\`\`

The output goes to the \`public/\` directory. Upload it to any static host (Netlify, Vercel, Cloudflare Pages, GitHub Pages, etc.).

## Deploy to Cloudflare Workers

\`wrangler.jsonc\` at the root is the deploy config: it names the Worker, runs \`hugo --gc --minify\`, and points the upload at \`public/\`. Connect this repository to Cloudflare Workers Builds and leave the commands Cloudflare offers as they are:

| Field           | Value                          |
| --------------- | ------------------------------ |
| Build command   | leave empty                    |
| Deploy command  | \`npx wrangler deploy\`          |
| Version command | \`npx wrangler versions upload\` |

The build belongs to \`wrangler.jsonc\` rather than to that field: Workers Builds reads a \`package.json\` to detect a framework, a Hugo site has none, and an empty build command deploys a \`public/\` that was never built. Filling the field in as well makes Hugo run twice.

Check one thing before the first deploy: \`name\` in \`wrangler.jsonc\` has to match the Worker's name in the Cloudflare dashboard. Workers Builds fails the build when they differ, and a deploy run by hand under another name goes to another Worker. A Worker imported from a repository is named after the repository, so an export pushed by GitHub Sync uses the repository name. A downloaded export has no repository and uses the name GitHub Sync suggests when it creates one for this site. If the Worker is named something else, change \`name\` to match — Cloudflare names each build token \`<worker-name> build token\`, so the token list is one place to read it.

Jant writes \`wrangler.jsonc\` once and never overwrites it, so a corrected name survives later syncs.

${redirectsNote}${feedsSection}## Project structure

\`\`\`
hugo.toml                 — Site configuration (baseURL, title, theme, params)
wrangler.jsonc            — Cloudflare Workers deploy config (see Deploy above)
content/
  _index.md               — Home section
  archive/_index.md       — Archive section
  collections/_index.md   — Collections directory section
  featured/_index.md      — Featured section
  {slug}/
    _index.md             — Thread root (branch bundle)
    {reply-slug}/
      index.md            — Reply (leaf bundle, not rendered as its own URL)
data/
  jant.toml               — Nav items, branding, display preferences, ordered collections directory
themes/jant/              — Bundled Hugo theme (overrideable via layouts/ at the site root)
static/                   — Copy files here to add them to the published site${staticListing}
\`\`\`

## Customizing

- **Site settings** — edit \`hugo.toml\` to change the baseURL, title, or pagination.
- **Jant metadata** — \`data/jant.toml\` drives nav and the collections directory, and is preserved across round-trip import.
- **Styles** — edit \`themes/jant/static/main.css\`, or drop a \`static/main.css\` at the site root to override.
- **Templates** — add files under \`layouts/\` at the site root to override the bundled theme.
- **Debugging** — from a Jant site project, run \`npx jant site export --url <site-url> --output ./my-site\`, then \`cd my-site && hugo serve\`.

## Fetching media locally

When the source site has a storage provider configured (R2/S3/local proxy), images and attachments in this export link to the provider URL instead of being bundled. That keeps the repo small but means the files aren't on disk — fine if Hugo can reach the internet, not fine if you want a fully self-contained archive.

To download every referenced media file into \`static/media/\` and rewrite the references to local paths, run this from the root of the export:

\`\`\`sh
npx @jant/core site pull-media --path .
\`\`\`

Safe to re-run; files already on disk are reused. Anything that fails to download keeps its original URL so the site still builds.

## Notes

- Each thread is a Hugo branch bundle. Replies live as nested leaf bundles with \`build.render = "never"\` so they do not produce standalone URLs; they render inside the thread page.
- \`/{reply-slug}/\` URLs are preserved via \`aliases:\` on the root post, so old links still land on the right thread anchor.${feedNote}
- Media is emitted under \`static/media/{id}.ext\` and referenced from a flat \`media:\` array on each post. When a storage provider has a configured public URL (R2/S3/local proxy), the exporter links to the provider URL instead of re-bundling the bytes.
- Posts with \`draft: true\` in front matter are only built when you pass \`--buildDrafts\` to \`hugo\` / \`hugo serve\`.
`;
}

// ---------------------------------------------------------------------------
// Re-exports for consumers (kept so existing entry points compile)
// ---------------------------------------------------------------------------

export {
  buildSiteIconAssets,
  buildExportedCollectionMetrics,
  buildExportedCollectionDirectoryItems,
  readStorageObjectBytes,
  getArchiveSummaryText,
  getMediaUrl,
  getPublicUrlForProvider,
};
