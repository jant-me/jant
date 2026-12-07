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
  WanderTrailWithForksResult,
  WanderWalkResult,
} from "../../services/wander.js";
import { getI18n } from "../../i18n/index.js";
import { ID_PREFIX, isTypeId } from "../../lib/ids.js";
import { getNavigationData } from "../../lib/navigation.js";
import { buildPageTitle } from "../../lib/page-title.js";
import { checkRequestRateLimit } from "../../lib/rate-limit.js";
import { renderPublicPage } from "../../lib/render.js";
import { now } from "../../lib/time.js";
import { assembleTimelineItems } from "../../lib/timeline.js";
import { canViewWander } from "../../lib/wander-access.js";
import {
  formatWanderGap,
  formatWanderTrailDate,
} from "../../lib/wander-format.js";
import { getViewLang, viewBasePath } from "../../lib/view-language.js";
import { WanderPage } from "../../ui/pages/WanderPage.js";

export { formatWanderGap, formatWanderTrailDate };

type Env = { Bindings: Bindings; Variables: AppVariables };

export const wanderRoutes = new Hono<Env>();

const DAY_SECONDS = 24 * 60 * 60;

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
  if (singleLine.length <= 56) return singleLine;
  return `${singleLine.slice(0, 55).trimEnd()}…`;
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

  const items = await assembleTimelineItems(c, postsToRender);
  const stopItem = items[0];
  if (!stopItem) return null;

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
    shortLabel: buildShortStopLabel(stopPost),
    altFork: extra?.altFork ?? null,
    trailDateLabel: formatWanderTrailDate(stopPublishedAt, timeZone),
    openingMetaLabel: formatWanderOpeningMeta(
      c,
      stopPublishedAt,
      result.stop.isOnThisDay,
    ),
  };

  const forks: WanderForkView[] = [];
  for (let i = 1; i < items.length; i += 1) {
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
 * Parse `?trail=id1,id2,...` into deduplicated post TypeIDs (capped at 50).
 */
function parseTrailQuery(raw: string | undefined): string[] {
  if (!raw) return [];
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (!id || seen.has(id) || !isTypeId(id, ID_PREFIX.post)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= 50) break;
  }
  return ids;
}

/**
 * Hydrate a multi-stop `WanderTrailWithForksResult` (all walked stops + next
 * fork cards after the last stop) in one batched `assembleTimelineItems` pass.
 */
export async function hydrateWanderTrail(
  c: Context<Env>,
  result: WanderTrailWithForksResult | null,
): Promise<WanderWalkView | null> {
  if (!result || result.stops.length === 0) return null;

  const stopIds = result.stops.map((s) => s.threadId);
  const forkIds = result.forks.map((f) => f.threadId);
  const fetched = await c.var.services.posts.getByIds([...stopIds, ...forkIds]);
  const postById = new Map(fetched.map((post) => [post.id, post]));

  const stopEntries: Array<{
    post: Post;
    isOnThisDay: boolean;
    gapSeconds: number | null;
  }> = [];
  for (const stop of result.stops) {
    const post = postById.get(stop.threadId);
    if (!post) continue;
    stopEntries.push({
      post,
      isOnThisDay: stop.isOnThisDay,
      gapSeconds: stop.gapSeconds,
    });
  }
  if (stopEntries.length === 0) return null;

  const forkEntries: Array<{ post: Post; gapSeconds: number }> = [];
  for (const ref of result.forks) {
    const post = postById.get(ref.threadId);
    if (!post) continue;
    forkEntries.push({ post, gapSeconds: ref.gapSeconds });
  }

  const allPosts = [
    ...stopEntries.map((e) => e.post),
    ...forkEntries.map((e) => e.post),
  ];
  const items = await assembleTimelineItems(c, allPosts);
  const timeZone = c.var.appConfig.timeZone;

  const stops: WanderStopView[] = [];
  for (let i = 0; i < stopEntries.length; i += 1) {
    const entry = stopEntries[i];
    const item = items[i];
    if (!entry || !item) continue;
    const publishedAt = entry.post.publishedAt ?? entry.post.createdAt;
    const gapSeconds = entry.gapSeconds;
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
    stops.push({
      threadId: entry.post.threadId,
      publishedAt,
      item,
      isOnThisDay: entry.isOnThisDay,
      gapLabel: gapSeconds != null ? formatWanderGap(c, gapSeconds) : null,
      gapDirection,
      shortLabel: buildShortStopLabel(entry.post),
      altFork: null,
      trailDateLabel: formatWanderTrailDate(publishedAt, timeZone),
      openingMetaLabel: formatWanderOpeningMeta(
        c,
        publishedAt,
        entry.isOnThisDay,
      ),
    });
  }
  if (stops.length === 0) return null;

  const forks: WanderForkView[] = [];
  for (let i = 0; i < forkEntries.length; i += 1) {
    const entry = forkEntries[i];
    const item = items[stopEntries.length + i];
    if (!entry || !item) continue;
    const absGapDays = Math.floor(Math.abs(entry.gapSeconds) / DAY_SECONDS);
    const gapDirection: WanderForkView["gapDirection"] =
      absGapDays < 1 ? "same" : entry.gapSeconds < 0 ? "earlier" : "later";
    const publishedAt = entry.post.publishedAt ?? entry.post.createdAt;
    forks.push({
      threadId: entry.post.threadId,
      publishedAt,
      item,
      gapLabel: formatWanderGap(c, entry.gapSeconds),
      gapDirection,
      trailDateLabel: formatWanderTrailDate(publishedAt, timeZone),
      shortLabel: buildShortStopLabel(entry.post),
    });
  }

  return {
    stops,
    forks,
    hasMore: forks.length > 0,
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
  const trailIds = parseTrailQuery(c.req.query("trail"));
  const fromThreadId = c.req.query("from")?.trim() || undefined;
  const viewLang = getViewLang(c);
  const effectiveLang = appConfig.multilingualEnabled
    ? (viewLang ?? appConfig.siteLanguage)
    : undefined;

  let walk: WanderWalkView | null;
  let navData: Awaited<ReturnType<typeof getNavigationData>>;

  if (trailIds.length > 0) {
    const [nav, trailResult] = await Promise.all([
      getNavigationData(c),
      c.var.services.wander.getTrailWithForks({
        asAuthor: isAuthenticated,
        multilingualEnabled: appConfig.multilingualEnabled,
        language: effectiveLang,
        timeZone: appConfig.timeZone,
        threadIds: trailIds,
        forkCount: 2,
      }),
    ]);
    navData = nav;
    walk = await hydrateWanderTrail(c, trailResult);
    if (!walk) {
      const initialStep = await c.var.services.wander.getInitialStopWithForks({
        asAuthor: isAuthenticated,
        multilingualEnabled: appConfig.multilingualEnabled,
        language: effectiveLang,
        timeZone: appConfig.timeZone,
        fromThreadId,
        forkCount: 2,
      });
      const hydrated = await hydrateWanderForkStep(c, initialStep);
      walk = hydrated
        ? {
            stops: [hydrated.stop],
            forks: hydrated.forks,
            hasMore: hydrated.forks.length > 0,
          }
        : null;
    }
  } else {
    const [nav, initialStep] = await Promise.all([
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
    navData = nav;
    const hydrated = await hydrateWanderForkStep(c, initialStep);
    walk = hydrated
      ? {
          stops: [hydrated.stop],
          forks: hydrated.forks,
          hasMore: hydrated.forks.length > 0,
        }
      : null;
  }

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
