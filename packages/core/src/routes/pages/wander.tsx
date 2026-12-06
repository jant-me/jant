/**
 * Wander Page Route
 *
 * Serves `/wander` (and language-prefixed `/:lang/wander`) as a serene
 * single-column semantic walk across time — 4 connected posts ready to scroll.
 */

import { msg } from "@lingui/core/macro";
import { Hono, type Context } from "hono";
import type {
  Bindings,
  Post,
  WanderAltForkView,
  WanderForkView,
  WanderStopView,
  WanderWalkView,
} from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import type {
  WanderForkRef,
  WanderForkStepResult,
  WanderWalkResult,
} from "../../services/wander.js";
import { getI18n } from "../../i18n/index.js";
import { getNavigationData } from "../../lib/navigation.js";
import { buildPageTitle } from "../../lib/page-title.js";
import { checkRequestRateLimit } from "../../lib/rate-limit.js";
import { renderPublicPage } from "../../lib/render.js";
import { now } from "../../lib/time.js";
import { assembleTimelineItems } from "../../lib/timeline.js";
import { canViewWander } from "../../lib/wander-access.js";
import { getViewLang, viewBasePath } from "../../lib/view-language.js";
import { WanderPage } from "../../ui/pages/WanderPage.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

export const wanderRoutes = new Hono<Env>();

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Format the directional time gap between two connected posts
 * ("3 months earlier", "2 years later", "Same day").
 */
export function formatWanderGap(c: Context<Env>, gapSeconds: number): string {
  const i18n = getI18n(c);
  const isEarlier = gapSeconds < 0;
  const diffDays = Math.floor(Math.abs(gapSeconds) / DAY_SECONDS);
  if (diffDays >= 365) {
    const years = Math.max(1, Math.round(diffDays / 365));
    if (isEarlier) {
      return years === 1
        ? i18n._(
            msg({
              message: "1 year earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 year older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} years earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple years older than the previous one",
            }),
            { count: years },
          );
    }
    return years === 1
      ? i18n._(
          msg({
            message: "1 year later",
            comment:
              "@context: Time gap on /wander when the next post is 1 year newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} years later",
            comment:
              "@context: Time gap on /wander when the next post is multiple years newer than the previous one",
          }),
          { count: years },
        );
  }
  if (diffDays >= 30) {
    const months = Math.min(11, Math.max(1, Math.round(diffDays / 30)));
    if (isEarlier) {
      return months === 1
        ? i18n._(
            msg({
              message: "1 month earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 month older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} months earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple months older than the previous one",
            }),
            { count: months },
          );
    }
    return months === 1
      ? i18n._(
          msg({
            message: "1 month later",
            comment:
              "@context: Time gap on /wander when the next post is 1 month newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} months later",
            comment:
              "@context: Time gap on /wander when the next post is multiple months newer than the previous one",
          }),
          { count: months },
        );
  }
  if (diffDays >= 1) {
    if (isEarlier) {
      return diffDays === 1
        ? i18n._(
            msg({
              message: "1 day earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 day older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} days earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple days older than the previous one",
            }),
            { count: diffDays },
          );
    }
    return diffDays === 1
      ? i18n._(
          msg({
            message: "1 day later",
            comment:
              "@context: Time gap on /wander when the next post is 1 day newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} days later",
            comment:
              "@context: Time gap on /wander when the next post is multiple days newer than the previous one",
          }),
          { count: diffDays },
        );
  }
  return i18n._(
    msg({
      message: "Same day",
      comment:
        "@context: Time gap label when two connected posts are from the same day",
    }),
  );
}

/**
 * Format a compact year.month marker for the Wander trail breadcrumb (e.g. "2025.03").
 */
export function formatWanderTrailDate(
  timestampSec: number,
  timeZone: string,
): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date(timestampSec * 1000));
    const y = parts.find((p) => p.type === "year")?.value ?? "";
    const m = parts.find((p) => p.type === "month")?.value ?? "";
    if (y && m) return `${y}.${m}`;
  } catch {
    // Fallback to UTC below.
  }
  const date = new Date(timestampSec * 1000);
  return `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

/**
 * Format the quiet opening temporal coordinate for the first stop on `/wander`
 * (e.g. "Mar 2025 · 1 year ago", "On this day · 2024", or "Jul 2026").
 */
export function formatWanderOpeningMeta(
  c: Context<Env>,
  publishedAt: number,
  isOnThisDay: boolean,
): string {
  const i18n = getI18n(c);
  const timeZone = c.var.appConfig.timeZone;
  const date = new Date(publishedAt * 1000);

  if (isOnThisDay) {
    let yearStr = String(date.getUTCFullYear());
    try {
      yearStr = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
      }).format(date);
    } catch {
      // Keep UTC year fallback.
    }
    const otd = i18n._(
      msg({
        message: "On this day",
        comment:
          "@context: Quiet label when a wander post was written on the same date in an earlier year",
      }),
    );
    return `${otd} · ${yearStr}`;
  }

  let monthYear: string;
  try {
    monthYear = new Intl.DateTimeFormat("en-US", {
      timeZone,
      month: "short",
      year: "numeric",
    }).format(date);
  } catch {
    monthYear = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  }

  const diffDays = Math.floor(Math.max(0, now() - publishedAt) / DAY_SECONDS);
  if (diffDays >= 365) {
    const years = Math.max(1, Math.round(diffDays / 365));
    const age =
      years === 1
        ? i18n._(
            msg({
              message: "1 year ago",
              comment:
                "@context: Relative age of the opening post on /wander when written 1 year ago",
            }),
          )
        : i18n._(
            msg({
              message: "{count} years ago",
              comment:
                "@context: Relative age of the opening post on /wander when written multiple years ago",
            }),
            { count: years },
          );
    return `${monthYear} · ${age}`;
  }
  if (diffDays >= 30) {
    const months = Math.min(11, Math.max(1, Math.round(diffDays / 30)));
    const age =
      months === 1
        ? i18n._(
            msg({
              message: "1 month ago",
              comment:
                "@context: Relative age of the opening post on /wander when written 1 month ago",
            }),
          )
        : i18n._(
            msg({
              message: "{count} months ago",
              comment:
                "@context: Relative age of the opening post on /wander when written multiple months ago",
            }),
            { count: months },
          );
    return `${monthYear} · ${age}`;
  }

  return monthYear;
}

function buildShortStopLabel(post: Post): string {
  const raw =
    post.title?.trim() ||
    post.quoteText?.trim() ||
    post.bodyText?.trim() ||
    post.url?.trim() ||
    "";
  const singleLine = raw.replace(/\s+/g, " ").trim();
  if (singleLine.length <= 36) return singleLine;
  return `${singleLine.slice(0, 35).trimEnd()}…`;
}

/**
 * Hydrate a list of `WanderForkRef` candidates into full `TimelineItemView`
 * fork cards in one batched `assembleTimelineItems` pass.
 */
export async function hydrateWanderForkCards(
  c: Context<Env>,
  refs: WanderForkRef[],
): Promise<WanderForkView[]> {
  if (refs.length === 0) return [];
  const fetched = await Promise.all(
    refs.map((r) => c.var.services.posts.getById(r.threadId)),
  );
  const postsToRender: Post[] = [];
  const gapByThread = new Map<string, number>();
  for (let i = 0; i < refs.length; i += 1) {
    const post = fetched[i];
    const ref = refs[i];
    if (!post || !ref) continue;
    postsToRender.push(post);
    gapByThread.set(post.threadId, ref.gapSeconds);
  }
  if (postsToRender.length === 0) return [];

  const items = await assembleTimelineItems(c, postsToRender);
  const timeZone = c.var.appConfig.timeZone;
  const forks: WanderForkView[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const post = postsToRender[i];
    if (!item || !post) continue;
    const gapSeconds = gapByThread.get(post.threadId) ?? 0;
    const absGapDays = Math.floor(Math.abs(gapSeconds) / DAY_SECONDS);
    const gapDirection: WanderForkView["gapDirection"] =
      absGapDays < 1 ? "same" : gapSeconds < 0 ? "earlier" : "later";
    const publishedAt = post.publishedAt ?? post.createdAt;
    forks.push({
      threadId: post.threadId,
      publishedAt,
      item,
      gapLabel: formatWanderGap(c, gapSeconds),
      gapDirection,
      trailDateLabel: formatWanderTrailDate(publishedAt, timeZone),
      shortLabel: buildShortStopLabel(post),
    });
  }
  return forks;
}

/**
 * Hydrate a single `WanderForkStepResult` (one stop + 2 full-card forks) in one
 * batched `assembleTimelineItems` pass.
 */
export async function hydrateWanderForkStep(
  c: Context<Env>,
  result: WanderForkStepResult | null,
  extra?: {
    altFork?: WanderAltForkView | null;
  },
): Promise<{ stop: WanderStopView; forks: WanderForkView[] } | null> {
  if (!result) return null;

  const ids = [result.stop.threadId, ...result.forks.map((f) => f.threadId)];
  const prevThreadId = result.prevThreadId ?? null;
  const prevIndex = prevThreadId ? ids.length : -1;
  if (prevThreadId) ids.push(prevThreadId);

  const fetched = await Promise.all(
    ids.map((id) => c.var.services.posts.getById(id)),
  );
  const stopPost = fetched[0];
  if (!stopPost) return null;

  const postsToRender: Post[] = [stopPost];
  const forkMetaByThread = new Map<string, number>();
  for (let i = 0; i < result.forks.length; i += 1) {
    const post = fetched[i + 1];
    const ref = result.forks[i];
    if (!post || !ref) continue;
    postsToRender.push(post);
    forkMetaByThread.set(post.threadId, ref.gapSeconds);
  }
  const prevPost = prevIndex >= 0 ? fetched[prevIndex] : null;
  const prevRenderIndex = prevPost ? postsToRender.length : -1;
  if (prevPost) postsToRender.push(prevPost);

  const items = await assembleTimelineItems(c, postsToRender);
  const stopItem = items[0];
  if (!stopItem) return null;

  const prevItem = prevRenderIndex >= 0 ? items[prevRenderIndex] : null;
  const prevColTitle = prevItem?.post.collections[0]?.title ?? null;
  const nextColTitle = stopItem.post.collections[0]?.title ?? null;
  const collectionTurnLabel =
    prevColTitle && nextColTitle && prevColTitle !== nextColTitle
      ? `${prevColTitle} → ${nextColTitle}`
      : null;

  const timeZone = c.var.appConfig.timeZone;
  const stopPublishedAt = stopPost.publishedAt ?? stopPost.createdAt;
  const gapSeconds = result.stop.gapSeconds;
  const absGapDays =
    gapSeconds != null ? Math.floor(Math.abs(gapSeconds) / DAY_SECONDS) : 0;
  const gapDirection: WanderStopView["gapDirection"] =
    gapSeconds == null
      ? undefined
      : absGapDays < 1
        ? "same"
        : gapSeconds < 0
          ? "earlier"
          : "later";

  const stopView: WanderStopView = {
    threadId: stopPost.threadId,
    publishedAt: stopPublishedAt,
    item: stopItem,
    isOnThisDay: result.stop.isOnThisDay,
    gapLabel: gapSeconds != null ? formatWanderGap(c, gapSeconds) : null,
    gapDirection,
    collectionTurnLabel,
    shortLabel: buildShortStopLabel(stopPost),
    altFork: extra?.altFork ?? null,
    trailDateLabel: formatWanderTrailDate(stopPublishedAt, timeZone),
    openingMetaLabel: formatWanderOpeningMeta(
      c,
      stopPublishedAt,
      result.stop.isOnThisDay,
    ),
  };

  const forkEndIndex = prevRenderIndex >= 0 ? prevRenderIndex : items.length;
  const forks: WanderForkView[] = [];
  for (let i = 1; i < forkEndIndex; i += 1) {
    const item = items[i];
    const post = postsToRender[i];
    if (!item || !post) continue;
    const fGapSeconds = forkMetaByThread.get(post.threadId) ?? 0;
    const fAbsGapDays = Math.floor(Math.abs(fGapSeconds) / DAY_SECONDS);
    const fGapDirection: WanderForkView["gapDirection"] =
      fAbsGapDays < 1 ? "same" : fGapSeconds < 0 ? "earlier" : "later";
    const publishedAt = post.publishedAt ?? post.createdAt;
    forks.push({
      threadId: post.threadId,
      publishedAt,
      item,
      gapLabel: formatWanderGap(c, fGapSeconds),
      gapDirection: fGapDirection,
      trailDateLabel: formatWanderTrailDate(publishedAt, timeZone),
      shortLabel: buildShortStopLabel(post),
    });
  }

  return { stop: stopView, forks };
}

/**
 * Hydrate a `WanderWalkResult` into render-ready `WanderWalkView` stops in one
 * batched `assembleTimelineItems` pass.
 */
export async function hydrateWanderWalk(
  c: Context<Env>,
  result: WanderWalkResult | null,
): Promise<WanderWalkView | null> {
  if (!result || result.stops.length === 0) return null;

  const fetched = await Promise.all(
    result.stops.map((s) => c.var.services.posts.getById(s.threadId)),
  );
  const postsToRender: Post[] = [];
  const metaByThread = new Map<
    string,
    { isOnThisDay: boolean; gapSeconds: number | null }
  >();
  for (let i = 0; i < result.stops.length; i += 1) {
    const post = fetched[i];
    const stop = result.stops[i];
    if (!post || !stop) continue;
    postsToRender.push(post);
    metaByThread.set(post.threadId, {
      isOnThisDay: stop.isOnThisDay,
      gapSeconds: stop.gapSeconds,
    });
  }
  if (postsToRender.length === 0) return null;

  const items = await assembleTimelineItems(c, postsToRender);
  const stops: WanderStopView[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const post = postsToRender[i];
    if (!item || !post) continue;
    const meta = metaByThread.get(post.threadId);
    stops.push({
      threadId: post.threadId,
      publishedAt: post.publishedAt ?? post.createdAt,
      item,
      isOnThisDay: meta?.isOnThisDay ?? false,
      gapLabel:
        meta?.gapSeconds != null ? formatWanderGap(c, meta.gapSeconds) : null,
    });
  }

  return {
    stops,
    forks: [],
    hasMore: result.hasMore,
  };
}

/**
 * Render `/wander` (and language-prefixed `/:lang/wander`).
 */
export async function renderWanderPage(c: Context<Env>): Promise<Response> {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.notFound();
  }

  const { searchPerMinute } = appConfig.rateLimit;
  if (!isAuthenticated && searchPerMinute > 0) {
    const rateLimit = await checkRequestRateLimit(c, {
      name: "wander",
      limit: searchPerMinute,
      windowSec: 60,
    });
    if (!rateLimit.ok) {
      c.header("Retry-After", String(rateLimit.retryAfterSec));
      return c.text("Too many requests. Please try again shortly.", 429);
    }
  }

  c.set("viewTarget", { kind: "path" });
  const fromThreadId = c.req.query("from")?.trim() || undefined;
  const viewLang = getViewLang(c);
  const effectiveLang = appConfig.multilingualEnabled
    ? (viewLang ?? appConfig.siteLanguage)
    : undefined;

  const [navData, initialStep] = await Promise.all([
    getNavigationData(c),
    c.var.services.wander.getInitialStopWithForks({
      asAuthor: isAuthenticated,
      multilingualEnabled: appConfig.multilingualEnabled,
      language: effectiveLang,
      timeZone: appConfig.timeZone,
      fromThreadId,
      forkCount: 2,
    }),
  ]);

  const hydrated = await hydrateWanderForkStep(c, initialStep);
  const walk: WanderWalkView | null = hydrated
    ? {
        stops: [hydrated.stop],
        forks: hydrated.forks,
        hasMore: hydrated.forks.length > 0,
      }
    : null;

  const i18n = getI18n(c);
  const wanderTitle = i18n._(
    msg({
      message: "Wander",
      comment: "@context: Browser page title for the Wander page",
    }),
  );

  c.header("Cache-Control", "private, no-store");

  return renderPublicPage(c, {
    page: "wander",
    title: buildPageTitle(wanderTitle, navData.siteName),
    noindex: true,
    navData,
    content: (
      <WanderPage
        walk={walk}
        isAuthenticated={isAuthenticated}
        viewLang={effectiveLang}
        basePath={viewBasePath(c) || appConfig.sitePathPrefix}
        indexedCount={appConfig.wander.publicReadyCount}
      />
    ),
  });
}

wanderRoutes.get("/", renderWanderPage);
