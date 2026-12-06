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
  WanderStopView,
  WanderWalkView,
} from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import type { WanderWalkResult } from "../../services/wander.js";
import { getI18n } from "../../i18n/index.js";
import { getNavigationData } from "../../lib/navigation.js";
import { buildPageTitle } from "../../lib/page-title.js";
import { checkRequestRateLimit } from "../../lib/rate-limit.js";
import { renderPublicPage } from "../../lib/render.js";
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

  const [navData, walkResult] = await Promise.all([
    getNavigationData(c),
    c.var.services.wander.getInitialWalk({
      asAuthor: isAuthenticated,
      multilingualEnabled: appConfig.multilingualEnabled,
      language: effectiveLang,
      timeZone: appConfig.timeZone,
      fromThreadId,
      // When anchored on a specific post (`?from=A`), return A + 3 new echoes
      // so the reader always receives 3 new stops per step.
      count: fromThreadId ? 4 : 3,
    }),
  ]);

  const walk = await hydrateWanderWalk(c, walkResult);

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
