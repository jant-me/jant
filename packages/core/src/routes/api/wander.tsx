/**
 * Wander API Routes
 *
 * - GET  /api/wander/continue    — append the next 4 semantically connected posts
 * - GET  /api/wander/shuffle     — start a fresh 4-post walk in another topic
 * - POST /api/wander/index-batch — authenticated settings batch backfill
 */

import { Hono, type Context } from "hono";
import type { Child } from "hono/jsx";
import { z } from "zod";
import type { Bindings } from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import { I18nProvider } from "../../i18n/context.js";
import { requireAuthApi } from "../../middleware/auth.js";
import { createEmbeddingProvider } from "../../lib/embedding.js";
import { checkRequestRateLimit } from "../../lib/rate-limit.js";
import { parseValidated } from "../../lib/schemas.js";
import { canViewWander } from "../../lib/wander-access.js";
import {
  hydrateWanderForkCards,
  hydrateWanderForkStep,
  hydrateWanderWalk,
} from "../pages/wander.js";
import {
  WanderForksPanel,
  WanderWalkStops,
} from "../../ui/pages/WanderPage.js";
import { renderIconsInline } from "../../ui/shared/icon-collector.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

export const wanderApiRoutes = new Hono<Env>();

const IndexBatchSchema = z.object({
  limit: z.number().int().min(1).max(50).optional(),
  rebuild: z.boolean().optional(),
});

function parseExcludeList(raw: string | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 120);
}

function parseOriginThreadId(
  originRaw: string | undefined,
  trailRaw: string | undefined,
): string | undefined {
  const direct = originRaw?.trim();
  if (direct) return direct;
  if (!trailRaw) return undefined;
  return trailRaw
    .split(",")
    .map((s) => s.trim())
    .find(Boolean);
}

function renderFragment(c: Context<Env>, node: Child): string {
  return renderIconsInline(() =>
    (<I18nProvider c={c}>{node}</I18nProvider>).toString(),
  );
}

async function enforceWanderRateLimit(
  c: Context<Env>,
): Promise<Response | null> {
  const { appConfig, isAuthenticated } = c.var;
  const { searchPerMinute } = appConfig.rateLimit;
  if (isAuthenticated || searchPerMinute <= 0) return null;
  const rateLimit = await checkRequestRateLimit(c, {
    name: "wander",
    limit: searchPerMinute,
    windowSec: 60,
  });
  if (!rateLimit.ok) {
    c.header("Retry-After", String(rateLimit.retryAfterSec));
    return c.json({ error: "Too many requests" }, 429);
  }
  return null;
}

wanderApiRoutes.get("/step", async (c) => {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.json({ error: "Wander is not available" }, 404);
  }
  const limited = await enforceWanderRateLimit(c);
  if (limited) return limited;

  const fromThreadId = c.req.query("from")?.trim();
  const toThreadId = c.req.query("to")?.trim();
  if (!fromThreadId || !toThreadId) {
    return c.json({ error: "Missing 'from' or 'to' parameter" }, 400);
  }

  const excludeThreadIds = parseExcludeList(c.req.query("exclude"));
  const originThreadId = parseOriginThreadId(
    c.req.query("origin"),
    c.req.query("trail"),
  );
  const requestedLang = c.req.query("lang")?.trim() || undefined;
  const language = appConfig.multilingualEnabled
    ? (requestedLang ?? appConfig.siteLanguage)
    : undefined;

  const stepResult = await c.var.services.wander.getNextStopWithForks({
    fromThreadId,
    toThreadId,
    originThreadId,
    excludeThreadIds,
    asAuthor: isAuthenticated,
    multilingualEnabled: appConfig.multilingualEnabled,
    language,
    timeZone: appConfig.timeZone,
    forkCount: 2,
  });

  const hydrated = await hydrateWanderForkStep(c, stepResult);
  if (!hydrated) {
    c.header("Cache-Control", "private, no-store");
    return c.json({
      threadId: null,
      trailDateLabel: null,
      openingMetaLabel: null,
      stopHtml: "",
      forksHtml: "",
      forkCount: 0,
    });
  }

  const stopHtml = renderFragment(
    c,
    <WanderWalkStops stops={[hydrated.stop]} animateEnter />,
  );
  const forksHtml = renderFragment(
    c,
    <WanderForksPanel forks={hydrated.forks} animateEnter />,
  );

  c.header("Cache-Control", "private, no-store");
  return c.json({
    threadId: hydrated.stop.threadId,
    trailDateLabel: hydrated.stop.trailDateLabel ?? null,
    openingMetaLabel: hydrated.stop.openingMetaLabel ?? null,
    stopHtml,
    forksHtml,
    forkCount: hydrated.forks.length,
  });
});

wanderApiRoutes.get("/forks", async (c) => {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.json({ error: "Wander is not available" }, 404);
  }
  const limited = await enforceWanderRateLimit(c);
  if (limited) return limited;

  const fromThreadId = c.req.query("from")?.trim();
  if (!fromThreadId) {
    return c.json({ error: "Missing 'from' parameter" }, 400);
  }

  const excludeThreadIds = parseExcludeList(c.req.query("exclude"));
  const originThreadId = parseOriginThreadId(
    c.req.query("origin"),
    c.req.query("trail"),
  );
  const requestedLang = c.req.query("lang")?.trim() || undefined;
  const language = appConfig.multilingualEnabled
    ? (requestedLang ?? appConfig.siteLanguage)
    : undefined;

  const refs = await c.var.services.wander.getForksForThread({
    fromThreadId,
    originThreadId,
    excludeThreadIds,
    asAuthor: isAuthenticated,
    multilingualEnabled: appConfig.multilingualEnabled,
    language,
    timeZone: appConfig.timeZone,
    forkCount: 2,
  });

  const forks = await hydrateWanderForkCards(c, refs);
  const forksHtml = renderFragment(
    c,
    <WanderForksPanel forks={forks} animateEnter />,
  );

  c.header("Cache-Control", "private, no-store");
  return c.json({
    forksHtml,
    forkCount: forks.length,
  });
});

wanderApiRoutes.get("/from", async (c) => {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.json({ error: "Wander is not available" }, 404);
  }
  const limited = await enforceWanderRateLimit(c);
  if (limited) return limited;

  const fromThreadId = c.req.query("from")?.trim();
  if (!fromThreadId) {
    return c.json({ error: "Missing 'from' parameter" }, 400);
  }

  const excludeThreadIds = parseExcludeList(c.req.query("exclude"));
  const requestedLang = c.req.query("lang")?.trim() || undefined;
  const language = appConfig.multilingualEnabled
    ? (requestedLang ?? appConfig.siteLanguage)
    : undefined;

  const stepResult = await c.var.services.wander.getInitialStopWithForks({
    fromThreadId,
    excludeThreadIds,
    asAuthor: isAuthenticated,
    multilingualEnabled: appConfig.multilingualEnabled,
    language,
    timeZone: appConfig.timeZone,
    forkCount: 2,
  });

  const hydrated = await hydrateWanderForkStep(c, stepResult);
  if (!hydrated) {
    c.header("Cache-Control", "private, no-store");
    return c.json({
      threadId: null,
      trailDateLabel: null,
      openingMetaLabel: null,
      stopHtml: "",
      forksHtml: "",
      forkCount: 0,
    });
  }

  const stopHtml = renderFragment(
    c,
    <WanderWalkStops stops={[hydrated.stop]} animateEnter />,
  );
  const forksHtml = renderFragment(
    c,
    <WanderForksPanel forks={hydrated.forks} animateEnter />,
  );

  c.header("Cache-Control", "private, no-store");
  return c.json({
    threadId: hydrated.stop.threadId,
    trailDateLabel: hydrated.stop.trailDateLabel ?? null,
    openingMetaLabel: hydrated.stop.openingMetaLabel ?? null,
    stopHtml,
    forksHtml,
    forkCount: hydrated.forks.length,
  });
});

wanderApiRoutes.get("/continue", async (c) => {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.json({ error: "Wander is not available" }, 404);
  }
  const limited = await enforceWanderRateLimit(c);
  if (limited) return limited;

  const fromThreadId = c.req.query("from")?.trim();
  if (!fromThreadId) {
    return c.json({ error: "Missing 'from' parameter" }, 400);
  }

  const excludeThreadIds = parseExcludeList(c.req.query("exclude"));
  const requestedLang = c.req.query("lang")?.trim() || undefined;
  const language = appConfig.multilingualEnabled
    ? (requestedLang ?? appConfig.siteLanguage)
    : undefined;

  const walkResult = await c.var.services.wander.continueWalk({
    fromThreadId,
    excludeThreadIds,
    asAuthor: isAuthenticated,
    multilingualEnabled: appConfig.multilingualEnabled,
    language,
    timeZone: appConfig.timeZone,
    count: 3,
  });

  const walk = await hydrateWanderWalk(c, walkResult);
  if (!walk || walk.stops.length === 0) {
    c.header("Cache-Control", "private, no-store");
    return c.json({ lastThreadId: null, hasMore: false, html: "" });
  }

  const html = renderFragment(
    c,
    <WanderWalkStops stops={walk.stops} animateEnter />,
  );
  const lastThreadId = walk.stops[walk.stops.length - 1]?.threadId ?? null;

  c.header("Cache-Control", "private, no-store");
  return c.json({
    lastThreadId,
    hasMore: walk.hasMore,
    html,
  });
});

wanderApiRoutes.get("/shuffle", async (c) => {
  const { appConfig, isAuthenticated } = c.var;
  if (!canViewWander(appConfig, isAuthenticated)) {
    return c.json({ error: "Wander is not available" }, 404);
  }
  const limited = await enforceWanderRateLimit(c);
  if (limited) return limited;

  const awayFromThreadId = c.req.query("away")?.trim() || undefined;
  const excludeThreadIds = parseExcludeList(c.req.query("exclude"));
  const requestedLang = c.req.query("lang")?.trim() || undefined;
  const language = appConfig.multilingualEnabled
    ? (requestedLang ?? appConfig.siteLanguage)
    : undefined;

  const stepResult = await c.var.services.wander.getShuffleStopWithForks({
    awayFromThreadId,
    excludeThreadIds,
    asAuthor: isAuthenticated,
    multilingualEnabled: appConfig.multilingualEnabled,
    language,
    timeZone: appConfig.timeZone,
    forkCount: 2,
  });

  const hydrated = await hydrateWanderForkStep(c, stepResult);
  if (!hydrated) {
    c.header("Cache-Control", "private, no-store");
    return c.json({
      threadId: null,
      trailDateLabel: null,
      openingMetaLabel: null,
      stopHtml: "",
      forksHtml: "",
      forkCount: 0,
    });
  }

  const stopHtml = renderFragment(
    c,
    <WanderWalkStops stops={[hydrated.stop]} animateEnter />,
  );
  const forksHtml = renderFragment(
    c,
    <WanderForksPanel forks={hydrated.forks} animateEnter />,
  );

  c.header("Cache-Control", "private, no-store");
  return c.json({
    threadId: hydrated.stop.threadId,
    trailDateLabel: hydrated.stop.trailDateLabel ?? null,
    openingMetaLabel: hydrated.stop.openingMetaLabel ?? null,
    stopHtml,
    forksHtml,
    forkCount: hydrated.forks.length,
  });
});

wanderApiRoutes.post("/index-batch", requireAuthApi(), async (c) => {
  if (c.var.appConfig.demoMode) {
    return c.json({ error: "Disabled in demo mode" }, 403);
  }
  const provider = createEmbeddingProvider(c.env);
  if (!provider) {
    return c.json({ error: "Embedding provider is not configured" }, 400);
  }
  const rawBody = await c.req.json().catch(() => ({}));
  const body = parseValidated(IndexBatchSchema, rawBody);

  const result = await c.var.services.wander.indexBatch(provider, {
    limit: body.limit ?? 20,
    rebuild: body.rebuild ?? false,
    multilingualEnabled: c.var.appConfig.multilingualEnabled,
  });

  return c.json(result);
});
