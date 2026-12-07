/**
 * Wander Trail Share Card Assembly
 *
 * Builds the server-rendered share card for a walked `/wander` trail:
 * a single mounted paper folio carrying the temporal itinerary in its header,
 * each walked stop along a clean left spine separated by directional time
 * gaps (no untaken branch hints), and a footer QR code pointing back to the
 * trail (`/wander?trail=...`, falling back to `/wander?from=<first>` when the
 * trail URL would exceed the clean QR scannability threshold).
 */

import { msg } from "@lingui/core/macro";
import type { Context } from "hono";
import { renderSVG } from "uqr";
import { getI18n } from "../i18n/index.js";
import { toLanguagePrefix } from "../i18n/locales.js";
import type { Bindings, Media, Post, PostView } from "../types.js";
import type { AppVariables } from "../types/app-context.js";
import { ID_PREFIX, isTypeId } from "./ids.js";
import { buildMediaMap } from "./media-helpers.js";
import {
  buildShareCardThreadPost,
  canShareAsImage,
  cardFiles,
  cardImages,
  quoteSize,
  storagePath,
  type ShareCardFile,
  type ShareCardImage,
  type ShareCardLayout,
  type ShareCardSite,
  type ShareCardThreadPost,
} from "./share-card.js";
import { extractSummaryHtml } from "./summary.js";
import {
  buildSiteUrl,
  extractDisplayDomain,
  sanitizeUrl,
  toPublicPath,
} from "./url.js";
import { createMediaContext, toPostView } from "./view.js";
import { canViewWander } from "./wander-access.js";
import {
  formatWanderGap,
  formatWanderSpan,
  formatWanderTrailDate,
} from "./wander-format.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

/**
 * Maximum QR payload length (characters) before falling back from
 * `/wander?trail=...` to `/wander?from=<first>`.
 *
 * At `ecc: "L"` inside an 82 px QR square, ~280 chars stays at QR Version 11
 * (61×61 modules, >=2.2 image px per module at 2x) — effortlessly scannable
 * even after chat compression while fitting 7–8 stops with canonical TypeIDs.
 */
export const WANDER_SHARE_QR_MAX_CHARS = 280;

/** Hard safety cap on stops per request (practically unbounded for real trails). */
export const WANDER_SHARE_MAX_STOPS = 100;

/** Per-stop image cap to keep multi-stop trails balanced and fast to paint. */
export const WANDER_SHARE_STOP_MAX_IMAGES = 3;

/** Per-stop non-image attachment cap. */
export const WANDER_SHARE_STOP_MAX_FILES = 2;

/**
 * Per-stop summary budgets tuned for multi-stop trails: short and medium notes
 * read in full while long essays open cleanly and fade into the paper.
 */
const WANDER_STOP_NOTE_MAX_BLOCKS = 4;
const WANDER_STOP_NOTE_MAX_CHARS = 420;
const WANDER_STOP_NOTE_MIN_HIDDEN_CHARS = 100;
const WANDER_STOP_ARTICLE_MAX_BLOCKS = 3;
const WANDER_STOP_ARTICLE_MAX_CHARS = 280;

export interface WanderShareStopThread {
  /** Total published posts in the Thread (root + replies). */
  total: number;
  /** Published posts folded between the root and the latest reply. */
  hidden: number;
  /** Opening root post, shown quieter above the latest reply. */
  root: ShareCardThreadPost & { date: string };
}

export interface WanderShareStopView {
  threadId: string;
  layout: ShareCardLayout;
  /** Formatted publish date as the timeline shows it. */
  date: string;
  /** Compact `YYYY.MM` marker used for the saved PNG filename. */
  trailDate: string;
  /** Directional gap from the previous stop (`null` for the opening stop). */
  gapLabel: string | null;
  /** Article title (titled notes only). */
  title?: string;
  /** Summary HTML from the TipTap renderer; trusted. */
  bodyHtml?: string;
  /** Whether the post continues past `bodyHtml`. */
  hasMore: boolean;
  /** Quote posts: quoted text, display size, attribution, and source domain. */
  quote?: {
    text: string;
    size: "short" | "medium" | "long";
    attribution?: string;
    source?: string;
  };
  /** Link posts: target page title and display domain. */
  link?: { title?: string; domain?: string };
  /** Visual attachments (photos / video posters / link preview). */
  images: ShareCardImage[];
  /** Visual attachments beyond the ones shown. */
  moreImages: number;
  /** Non-visual attachments listed under the stop. */
  files: ShareCardFile[];
  /** Non-visual attachments beyond the ones listed. */
  moreFiles: number;
  /** Content language of this stop. */
  language?: string;
  /** Thread context when the stop is a multi-post Thread; absent for standalone posts. */
  thread?: WanderShareStopThread;
}

export interface WanderShareCardView {
  /** Localized "Wander" card heading. */
  title: string;
  /** Quiet header summary, e.g. "4 stops · 3 years". */
  metaLabel: string;
  stops: WanderShareStopView[];
  siteName: string;
  /** Same-origin URL of the site avatar, or null when the site has none. */
  avatarUrl: string | null;
  /** Public address shown under the site name (e.g. "example.com/wander"). */
  siteAddress: string;
  /** Absolute Wander URL encoded in the QR code. */
  permalink: string;
  /** QR code for `permalink`, as SVG markup from `uqr`. */
  qrSvg: string;
  /** Download filename without extension. */
  fileName: string;
  /** Document language for typography rules (CJK vs Latin leading). */
  language?: string;
}

/**
 * Build the QR destination URL for a Wander trail:
 * prefers `/wander?trail=<id1,id2,...>` when within {@link WANDER_SHARE_QR_MAX_CHARS},
 * otherwise falls back cleanly to `/wander?from=<firstThreadId>`.
 *
 * @param options - Site origin, path prefix, optional non-primary language, and stop IDs
 * @returns The absolute QR URL and the Wander display address
 *
 * @example
 * ```ts
 * buildWanderShareQrTarget({
 *   siteOrigin: "https://example.com",
 *   sitePathPrefix: "",
 *   threadIds: ["pst_01...", "pst_02..."],
 * });
 * ```
 */
export function buildWanderShareQrTarget(options: {
  siteOrigin: string;
  sitePathPrefix: string;
  langPrefix?: string;
  threadIds: string[];
}): { permalink: string; siteAddress: string; usedFallback: boolean } {
  const safeLangPrefix =
    options.langPrefix && /^[a-z0-9-]+$/i.test(options.langPrefix)
      ? options.langPrefix.toLowerCase()
      : undefined;
  const wanderRelativePath = safeLangPrefix
    ? `/${safeLangPrefix}/wander`
    : "/wander";
  const publicWanderPath = toPublicPath(
    wanderRelativePath,
    options.sitePathPrefix,
  );
  const baseUrl = new URL(
    publicWanderPath,
    buildSiteUrl(options.siteOrigin, ""),
  );

  let decodedPath = baseUrl.pathname;
  try {
    decodedPath = decodeURI(decodedPath);
  } catch {
    // Keep encoded path when it cannot be decoded.
  }
  const siteAddress = `${baseUrl.host}${decodedPath}`.replace(/\/$/, "");

  const trailUrl = `${baseUrl.toString()}?trail=${options.threadIds.join(",")}`;
  const firstId = options.threadIds[0] ?? "";
  if (trailUrl.length <= WANDER_SHARE_QR_MAX_CHARS || !firstId) {
    return { permalink: trailUrl, siteAddress, usedFallback: false };
  }
  return {
    permalink: `${baseUrl.toString()}?from=${encodeURIComponent(firstId)}`,
    siteAddress,
    usedFallback: true,
  };
}

function buildWanderStopView(
  post: Pick<
    Post,
    | "id"
    | "threadId"
    | "format"
    | "body"
    | "previewImageKey"
    | "publishedAt"
    | "createdAt"
  >,
  view: PostView,
  media: Media[],
  site: ShareCardSite,
  meta: {
    trailDate: string;
    gapLabel: string | null;
  },
): WanderShareStopView {
  const layout: ShareCardLayout =
    post.format === "note" ? (view.title ? "article" : "note") : post.format;

  const summary = post.body
    ? layout === "note"
      ? extractSummaryHtml(
          post.body,
          WANDER_STOP_NOTE_MAX_BLOCKS,
          WANDER_STOP_NOTE_MAX_CHARS,
          WANDER_STOP_NOTE_MIN_HIDDEN_CHARS,
          { namespace: post.id },
        )
      : extractSummaryHtml(
          post.body,
          WANDER_STOP_ARTICLE_MAX_BLOCKS,
          WANDER_STOP_ARTICLE_MAX_CHARS,
          0,
          { namespace: post.id },
        )
    : null;

  const safeUrl = view.url ? sanitizeUrl(view.url) : "";
  const domain = safeUrl
    ? (extractDisplayDomain(safeUrl) ?? undefined)
    : undefined;

  return {
    threadId: post.threadId,
    layout,
    date: view.publishedAtFormatted,
    trailDate: meta.trailDate,
    gapLabel: meta.gapLabel,
    title: layout === "article" ? view.title : undefined,
    bodyHtml: summary?.html || undefined,
    hasMore: summary?.hasMore ?? false,
    quote:
      layout === "quote" && view.quoteText
        ? {
            text: view.quoteText,
            size: quoteSize(view.quoteText),
            attribution: view.title || undefined,
            source: domain,
          }
        : undefined,
    link:
      layout === "link"
        ? { title: view.title || undefined, domain }
        : undefined,
    ...cardImages(
      media,
      post.previewImageKey,
      site.sitePathPrefix,
      WANDER_SHARE_STOP_MAX_IMAGES,
    ),
    ...cardFiles(media, WANDER_SHARE_STOP_MAX_FILES),
    language: view.language,
  };
}

/**
 * Load the walked posts in order, drop any unshareable (draft/private) posts,
 * and assemble a render-ready {@link WanderShareCardView}.
 *
 * @param c - Hono context (services, appConfig, i18n)
 * @param rawThreadIds - Ordered thread IDs walked on `/wander`
 * @param options - Optional view language for multilingual sites
 * @returns The assembled Wander share card, or null when Wander is unavailable
 *   or no shareable stops remain
 */
export async function assembleWanderShareCard(
  c: Context<Env>,
  rawThreadIds: string[],
  options?: { lang?: string },
): Promise<WanderShareCardView | null> {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) return null;

  const uniqueIds: string[] = [];
  const seen = new Set<string>();
  for (const raw of rawThreadIds) {
    const id = raw.trim();
    if (!id || seen.has(id) || !isTypeId(id, ID_PREFIX.post)) continue;
    seen.add(id);
    uniqueIds.push(id);
    if (uniqueIds.length >= WANDER_SHARE_MAX_STOPS) break;
  }
  if (uniqueIds.length === 0) return null;

  const fetched = await c.var.services.posts.getByIds(uniqueIds);
  const posts = fetched.filter((post) => canShareAsImage(post));
  if (posts.length === 0) return null;

  const mediaCtx = createMediaContext(appConfig);
  const rootIds = posts.map((p) => p.id);
  const threadContexts =
    await c.var.services.posts.getThreadTimelineContext(rootIds);

  const shareableReplies = new Map<
    string,
    { reply: Post; totalReplyCount: number }
  >();
  const mediaPostIds = new Set<string>(rootIds);
  for (const post of posts) {
    const ctx = threadContexts.get(post.id);
    if (
      ctx &&
      ctx.totalReplyCount > 0 &&
      ctx.latestReply &&
      canShareAsImage(ctx.latestReply)
    ) {
      shareableReplies.set(post.id, {
        reply: ctx.latestReply,
        totalReplyCount: ctx.totalReplyCount,
      });
      mediaPostIds.add(ctx.latestReply.id);
    }
  }

  const rawMediaMap = await c.var.services.media.getByPostIds([
    ...mediaPostIds,
  ]);
  const mediaMap = buildMediaMap(
    rawMediaMap,
    mediaCtx.r2PublicUrl,
    mediaCtx.imageTransformUrl,
    mediaCtx.s3PublicUrl,
    mediaCtx.localPublicUrl,
    mediaCtx.sitePathPrefix,
  );

  const site: ShareCardSite = {
    siteName: appConfig.siteName,
    siteAvatar: appConfig.siteAvatar,
    siteOrigin: appConfig.siteOrigin || new URL(c.req.url).origin,
    sitePathPrefix: appConfig.sitePathPrefix,
  };

  const timeZone = appConfig.timeZone;
  const timestamps: number[] = [];
  const stops: WanderShareStopView[] = [];

  for (let i = 0; i < posts.length; i += 1) {
    const post = posts[i];
    if (!post) continue;
    const publishedAt = post.publishedAt ?? post.createdAt;
    timestamps.push(publishedAt);

    let gapLabel: string | null = null;
    const prevTs = i > 0 ? timestamps[i - 1] : undefined;
    if (prevTs !== undefined) {
      gapLabel = formatWanderGap(c, publishedAt - prevTs);
    }

    const rootRawMedia = rawMediaMap.get(post.id) ?? [];
    const rootView = toPostView(
      { ...post, mediaAttachments: mediaMap.get(post.id) ?? [] },
      mediaCtx,
    );
    const trailDate = formatWanderTrailDate(publishedAt, timeZone);
    const replyInfo = shareableReplies.get(post.id);

    if (replyInfo) {
      const { reply, totalReplyCount } = replyInfo;
      const replyRawMedia = rawMediaMap.get(reply.id) ?? [];
      const replyView = toPostView(
        { ...reply, mediaAttachments: mediaMap.get(reply.id) ?? [] },
        mediaCtx,
      );
      const stopView = buildWanderStopView(
        reply,
        replyView,
        replyRawMedia,
        site,
        {
          trailDate,
          gapLabel,
        },
      );
      stops.push({
        ...stopView,
        thread: {
          total: totalReplyCount + 1,
          hidden: Math.max(0, totalReplyCount - 1),
          root: {
            ...buildShareCardThreadPost(
              post,
              rootView,
              rootRawMedia,
              site.sitePathPrefix,
            ),
            date: rootView.publishedAtFormatted,
          },
        },
      });
    } else {
      stops.push(
        buildWanderStopView(post, rootView, rootRawMedia, site, {
          trailDate,
          gapLabel,
        }),
      );
    }
  }

  const i18n = getI18n(c);
  const title = i18n._(
    msg({
      message: "Wander",
      comment: "@context: Heading on the Wander trail share image card",
    }),
  );
  const stopsLabel =
    stops.length === 1
      ? i18n._(
          msg({
            message: "1 stop",
            comment: "@context: Stop count on a Wander share card with 1 stop",
          }),
        )
      : i18n._(
          msg({
            message: "{count} stops",
            comment:
              "@context: Stop count on a Wander share card with multiple stops",
          }),
          { count: stops.length },
        );

  const minTs = Math.min(...timestamps);
  const maxTs = Math.max(...timestamps);
  const spanLabel = formatWanderSpan(c, maxTs - minTs);
  const metaLabel = spanLabel ? `${stopsLabel} · ${spanLabel}` : stopsLabel;

  const requestedPrefix = options?.lang?.trim().toLowerCase();
  const primaryPrefix = toLanguagePrefix(appConfig.siteLanguage);
  const matchedSecondaryLang =
    appConfig.multilingualEnabled &&
    requestedPrefix &&
    requestedPrefix !== primaryPrefix
      ? appConfig.additionalLanguages.find(
          (tag) => toLanguagePrefix(tag) === requestedPrefix,
        )
      : undefined;
  const langPrefix = matchedSecondaryLang
    ? toLanguagePrefix(matchedSecondaryLang)
    : undefined;

  const { permalink, siteAddress } = buildWanderShareQrTarget({
    siteOrigin: site.siteOrigin,
    sitePathPrefix: site.sitePathPrefix,
    langPrefix,
    threadIds: posts.map((p) => p.threadId),
  });

  const firstDate = stops[0]?.trailDate.replace(".", "-") ?? "";
  const lastDate = stops[stops.length - 1]?.trailDate.replace(".", "-") ?? "";
  const fileName =
    firstDate && lastDate && firstDate !== lastDate
      ? `wander-${firstDate}-to-${lastDate}`
      : `wander-${stops.length}-stops`;

  return {
    title,
    metaLabel,
    stops,
    siteName: site.siteName,
    avatarUrl: site.siteAvatar
      ? storagePath(site.siteAvatar, site.sitePathPrefix)
      : null,
    siteAddress,
    permalink,
    qrSvg: renderSVG(permalink, { ecc: "L", border: 2 }),
    fileName,
    language:
      stops[0]?.language || matchedSecondaryLang || appConfig.siteLanguage,
  };
}
