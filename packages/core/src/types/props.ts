/**
 * Page-Level Props & Feed Data Types
 */

import type {
  ArchiveLayout,
  ArchiveSort,
  ArchiveVisibility,
  CollectionSortOrder,
  Format,
  SmartCollectionSortOrder,
} from "./constants.js";
import type { PostFilterSelection } from "../lib/filter-dimensions.js";
import type {
  Collection,
  CollectionDirectoryItem,
  SmartCollection,
} from "./entities.js";
import type {
  PostView,
  FeedPostView,
  LanguageAlternate,
  LanguageSwitcherOption,
  TimelineItemView,
  ThreadPreviewView,
  SearchResultView,
  ArchiveGroup,
} from "./views.js";
import type { DiscoverMode } from "../lib/discover.js";

// =============================================================================
// Page-Level Props
// =============================================================================

/** Props for the home page component */
export interface HomePageProps {
  items: TimelineItemView[];
  currentPage: number;
  totalPages: number;
  baseUrl: string;
  isAuthenticated: boolean;
  signinUrl: string;
}

/** A link to another language's version of a post. */
export interface PostTranslationLinkView {
  href: string;
  /** The language's own name for itself, e.g. "日本語". */
  label: string;
  /** Canonical BCP 47 tag. */
  lang: string;
}

/** A single related post shown quietly at the bottom of a post page. */
export interface RelatedPostView {
  threadId: string;
  href: string;
  format: Format;
  dateLabel: string;
  title: string | null;
  summary: string | null;
  excerpt: string;
  quoteText: string | null;
  linkDomain: string | null;
  previewIconUrl: string | null;
  isPrivate: boolean;
}

/** Props for the single post page component */
export interface PostPageProps {
  post: PostView;
  threadPosts?: PostView[];
  /** Hide owner-only actions while preserving the public post rendering. */
  isPreview?: boolean;
  /**
   * Other-language versions of this post. Rendered as one quiet sentence
   * after the post — a reader who cannot read this one needs a way out that
   * does not involve guessing at the language switcher.
   */
  translations?: PostTranslationLinkView[];
  /** Semantically related posts rendered quietly at the bottom of the post. */
  relatedPosts?: RelatedPostView[];
  /** Link into `/wander?from=<threadId>` when Wander is enabled for this viewer. */
  wanderFromHref?: string;
}

export interface WanderAltForkView {
  threadId: string;
  label: string;
}

export interface WanderStopView {
  threadId: string;
  publishedAt: number;
  item: TimelineItemView;
  isOnThisDay?: boolean;
  /** Time distance from the previous stop in the walk (null for the first stop). */
  gapLabel: string | null;
  /** Direction of the time jump from the previous stop. */
  gapDirection?: "earlier" | "later" | "same";
  /** Quiet label when stepping across two distinct collections (e.g. "Articles → Wisdom"). */
  collectionTurnLabel?: string | null;
  /** Compact snippet for this stop, used as a preview when toggling back to it. */
  shortLabel?: string;
  /** The unchosen sibling fork at this crossroads, allowing a one-click switch. */
  altFork?: WanderAltForkView | null;
  /** Compact year/month label for the trail breadcrumb (e.g. "2025.03"). */
  trailDateLabel?: string;
  /** Opening relative-age or date label (e.g. "Mar 2025 · 1 year ago"). */
  openingMetaLabel?: string;
}

export interface WanderForkView {
  threadId: string;
  publishedAt: number;
  item: TimelineItemView;
  gapLabel: string;
  gapDirection: "earlier" | "later" | "same";
  trailDateLabel: string;
  shortLabel: string;
}

export interface WanderWalkView {
  stops: WanderStopView[];
  forks: WanderForkView[];
  hasMore: boolean;
}

export interface WanderPageProps {
  walk: WanderWalkView | null;
  isAuthenticated: boolean;
  viewLang?: string;
  basePath: string;
  indexedCount: number;
}

/** Props for the featured page component */
export interface FeaturedPageProps {
  items: TimelineItemView[];
  currentPage: number;
  totalPages: number;
  baseUrl: string;
}

export type { ArchiveLayout, ArchiveSort, ArchiveVisibility };

/**
 * What the archive page is currently showing.
 *
 * The selection itself is the shared dimension vocabulary — the chip bar builds
 * its links by handing an edited copy back to the same serializer the route
 * parses with, so a chip can never spell a filter the route cannot read.
 * `layout` and `sort` sit beside it because they shape the rendering, not the
 * result set.
 */
export interface ArchiveFilters {
  selection: PostFilterSelection;
  /** Omitted when the site's configured default layout is active */
  layout?: ArchiveLayout;
  /** Omitted when the default `published` axis is active */
  sort?: ArchiveSort;
}

/** Props for the archive page component */
export interface ArchivePageProps {
  /** Month-based groups used by grid view */
  groups: ArchiveGroup[];
  /** Flat timeline items used by list view (skips month grouping) */
  items?: TimelineItemView[];
  /**
   * Layout to use when the URL names none. Comes from the site's
   * `ARCHIVE_DEFAULT_LAYOUT` setting.
   */
  defaultLayout?: ArchiveLayout;
  totalCount: number;
  /**
   * Matches the same view with every filter cleared. Lets the count say how
   * much the active filter removed; omitted when nothing is filtered.
   */
  baselineCount?: number;
  currentPage: number;
  totalPages: number;
  filters: ArchiveFilters;
  availableYears: number[];
  availableCollections: { id: string; slug: string; title: string }[];
  isAuthenticated: boolean;
  /**
   * Public path this page's own URLs are built from — the deployment prefix
   * plus, in a language view, that language's prefix (`/blog/en`). Every link
   * the archive generates is a link back to itself with different filters, so
   * this is the only prefix it needs.
   */
  basePath?: string;
  timeZone?: string;
  /** Href for the RSS feed matching current filters */
  feedHref?: string;
}

/** Props for the search page component */
/**
 * Why a search page shows no results for its query: the search itself failed,
 * or a signed-out reader went over the per-client search limit.
 */
export type SearchPageError = "failed" | "rate-limited";

export interface SearchPageProps {
  query: string;
  results: SearchResultView[];
  error?: SearchPageError;
  hasMore: boolean;
  page: number;
  /** Public path this page's own URLs are built from. See `ArchivePageProps`. */
  basePath?: string;
  isAuthenticated?: boolean;
}

/** Props for the single collection page component */
export interface CollectionPageProps {
  collections: Collection[];
  items: TimelineItemView[];
  totalThreadCount: number;
  currentPage: number;
  totalPages: number;
  pagePath: string;
  baseUrl: string;
  currentSort: CollectionSortOrder;
  defaultSort: CollectionSortOrder;
  showRatingSort: boolean;
  isAuthenticated: boolean;
  isInNavigation?: boolean;
  /** Deployment path prefix. Used for links to admin surfaces. */
  sitePathPrefix?: string;
  /**
   * Public path prefix for reader-facing links, which in a language view also
   * carries that language's prefix. Defaults to `sitePathPrefix`.
   */
  basePath?: string;
  /**
   * Set when the collection is empty in this language but not in the others.
   * The empty state then says which language is missing and offers the ones
   * that have something — an empty page with no way out is a dead end.
   */
  emptyInLanguage?: {
    /** The current language's own name for itself. */
    languageLabel: string;
    /** This collection in each of the site's other languages. */
    alternatives: LanguageSwitcherOption[];
  };
  /** Href for this collection selection's Atom feed when feeds are enabled. */
  feedHref?: string;
}

/** Props for the smart collection page component */
export interface SmartCollectionPageProps {
  smartCollection: SmartCollection;
  items: TimelineItemView[];
  totalThreadCount: number;
  currentPage: number;
  totalPages: number;
  pagePath: string;
  baseUrl: string;
  currentSort: SmartCollectionSortOrder;
  defaultSort: SmartCollectionSortOrder;
  showRatingSort: boolean;
  /** One sentence naming what the conditions gather. Shown to every reader. */
  conditionSummary: string;
  /** Archive URL showing the same posts, for a reader who wants to narrow. */
  conditionHref: string;
  isAuthenticated: boolean;
  isInNavigation?: boolean;
  /** Deployment path prefix. Used for links to admin surfaces. */
  sitePathPrefix?: string;
  /**
   * Public path prefix for reader-facing links, which in a language view also
   * carries that language's prefix. Defaults to `sitePathPrefix`.
   */
  basePath?: string;
  /** Href for this smart collection's Atom feed when feeds are enabled. */
  feedHref?: string;
}

/** Props for the collections list page component */
export interface CollectionsPageProps {
  items: CollectionDirectoryItem[];
  isAuthenticated: boolean;
  /**
   * TypeIDs of the collections and smart collections already in the site
   * navigation. Both kinds share one list: the directory offers them the
   * same action, and their ID prefixes keep them apart.
   */
  navigationCollectionIds?: string[];
  /**
   * Whether each collection offers its feed. `/subscribe` lists only the
   * site-wide feeds, so the directory is where a reader is handed a
   * collection's — beside the collection itself.
   */
  feedsEnabled?: boolean;
  /** Deployment path prefix. Used for links to admin surfaces. */
  sitePathPrefix?: string;
  /**
   * Public path prefix for reader-facing links, which in a language view also
   * carries that language's prefix. Defaults to `sitePathPrefix`.
   */
  basePath?: string;
  siteOrigin?: string;
}

// =============================================================================
// Feed Data Types
// =============================================================================

/** Data passed to RSS/Atom feed renderers */
/**
 * The display text a feed writes, in the language the site's reader pages
 * use. Text for a person to read, never for a consumer to parse: the counts
 * and kinds behind it are attributes of their own.
 */
export interface FeedLabels {
  /** A video attachment's link: "Watch video". */
  watchVideo: string;
  /** A linked video's link: "Watch on YouTube". */
  watchOn: (provider: string) => string;
  /** The link to the replies a Thread's fold leaves out. */
  morePosts: (count: number) => string;
  /** Alt text for a link preview's image. */
  linkPreview: string;
  /** Alt text for a linked video's preview image. */
  videoPreview: string;
  /** Alt text for a linked video's preview image, naming its provider. */
  providerVideo: (provider: string) => string;
  /** Name for an audio attachment with no file name. */
  audio: string;
  /** Name for a text attachment with no file name. */
  attachedText: string;
  /** Name for any other attachment with no file name. */
  attachment: string;
}

export interface FeedData {
  siteName: string;
  /** The display text the feed writes. */
  labels: FeedLabels;
  siteDescription: string;
  siteUrl: string;
  siteLanguage: string;
  /** Optional feed-specific title shown in RSS/Atom readers. */
  title?: string;
  selfUrl: string;
  posts: FeedPostView[];
  /**
   * The site's avatar, for `atom:icon`. Readers show it beside the feed, and
   * a directory listing the site has no other machine-readable place to find
   * it. Omitted when the site has no avatar; Atom has no empty-icon form.
   */
  siteIconUrl?: string;
  /**
   * Effective Jant Discover mode, declared in the feed header. Omitted means
   * the feed says nothing about Discover — which a crawler reads as "this
   * site predates the protocol", not as `none`.
   */
  discover?: DiscoverMode;
  /** Absolute URL of the feed a Discover crawler should poll, if any. */
  discoverFeedUrl?: string | null;
  /**
   * Absolute URL of the site's featured feed, named beside `discoverFeedUrl`
   * under `latest` so a directory can show featured posts on one list and
   * everything on another. Null under `featured`, where `discoverFeedUrl`
   * already is that feed, and under `none`.
   */
  discoverFeaturedFeedUrl?: string | null;
  /**
   * Absolute URL of the endpoint a directory asks whether posts it holds are
   * still in these feeds, scoped to this feed's language view. Null under
   * `none`.
   */
  discoverStatusUrl?: string | null;
  /**
   * The same feed in the site's other languages. Empty on a single-language
   * site.
   */
  languageAlternates?: LanguageAlternate[];
}

// =============================================================================
// Timeline Types
// =============================================================================

/**
 * Display mode for timeline cards.
 * - `compact` — condensed view for constrained contexts
 * - `feed`    — standard timeline card (default)
 * - `detail`  — full single-post page view
 */
export type CardMode = "compact" | "feed" | "detail";

export interface PostFooterDisplayOptions {
  hideActions?: boolean;
  hideReply?: boolean;
  hideTimestamp?: boolean;
}

export interface TimelineCardDisplayOptions {
  hideStatusBadges?: boolean;
  hideRating?: boolean;
  /** Render full body HTML in feed contexts that would otherwise use summaries. */
  showFullBody?: boolean;
  /** Clamp long titled articles in-place with "Read more" instead of navigating away. */
  expandInPlace?: boolean;
  footer?: PostFooterDisplayOptions;
}

/** Props for per-type timeline cards */
export interface TimelineCardProps {
  post: PostView;
  mode?: CardMode;
  display?: TimelineCardDisplayOptions;
}

/**
 * Props for thread inline preview: the timeline's view of the thread, taken
 * whole, so a field the timeline resolves cannot be dropped on the way in.
 */
export interface ThreadPreviewProps extends ThreadPreviewView {
  rootPost: PostView;
}

/** Props for the timeline feed wrapper */
export interface TimelineFeedProps {
  items: TimelineItemView[];
  baseUrl: string;
  currentPage?: number;
  totalPages?: number;
}
