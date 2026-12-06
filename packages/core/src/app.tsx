/**
 * Jant App Factory
 */

import { Hono, type Context } from "hono";
import { i18nMiddleware } from "./i18n/index.js";
import type { Bindings } from "./types.js";

// Routes - Auth
import { setupRoutes } from "./routes/auth/setup.js";
import { limitApiSignin, signinRoutes } from "./routes/auth/signin.js";
import { resetRoutes } from "./routes/auth/reset.js";
import { devAuthRoutes } from "./routes/auth/dev.js";
import { hostedSsoRoutes } from "./routes/auth/hosted-sso.js";
import { hostedDomainCheckRoutes } from "./routes/hosted/domain-check.js";

// Routes - Pages
import { homeRoutes } from "./routes/pages/home.js";
import { languageRoutes } from "./routes/pages/language.js";
import { pageRoutes } from "./routes/pages/page.js";
import { collectionRoutes } from "./routes/pages/collection.js";
import { archiveRoutes } from "./routes/pages/archive.js";
import { searchRoutes } from "./routes/pages/search.js";
import { featuredRoutes } from "./routes/pages/featured.js";
import { subscribeRoutes } from "./routes/pages/subscribe.js";
import { wanderRoutes } from "./routes/pages/wander.js";
import { latestRoutes } from "./routes/pages/latest.js";
import { collectionsPageRoutes } from "./routes/pages/collections.js";
import { newPostRoutes } from "./routes/pages/new.js";
import { partialPageRoutes } from "./routes/pages/partials.js";
import { themeSampleRoutes } from "./routes/pages/theme-sample.js";
import { brandRoutes } from "./routes/pages/brand.js";

// Routes - Settings (admin)
import { settingsRoutes } from "./routes/dash/settings.js";
import { customUrlsRoutes } from "./routes/dash/custom-urls.js";

// Routes - API
import { postsApiRoutes } from "./routes/api/posts.js";
import { threadsApiRoutes } from "./routes/api/threads.js";
import { attachmentsApiRoutes } from "./routes/api/attachments.js";
import { navItemsApiRoutes } from "./routes/api/nav-items.js";
import { collectionsApiRoutes } from "./routes/api/collections.js";
import { smartCollectionsApiRoutes } from "./routes/api/smart-collections.js";
import { settingsApiRoutes } from "./routes/api/settings.js";
import { uploadApiRoutes } from "./routes/api/upload.js";
import { mediaApiRoutes } from "./routes/api/media.js";
import { uploadsApiRoutes } from "./routes/api/uploads.js";
import { searchApiRoutes } from "./routes/api/search.js";
import { mcpApiRoutes } from "./routes/api/mcp.js";
import { customUrlsApiRoutes } from "./routes/api/custom-urls.js";
import { exportApiRoutes } from "./routes/api/export.js";
import { paletteApiRoutes } from "./routes/api/palette.js";
import { internalApiTokensRoutes } from "./routes/api/internal/api-tokens.js";
import { internalSitesRoutes } from "./routes/api/internal/sites.js";
import {
  githubSyncWebhookRoutes,
  githubSyncAdminRoutes,
} from "./routes/api/github-sync.js";
import { telegramWebhookRoutes } from "./routes/api/telegram.js";
import { internalSearchReindexRoutes } from "./routes/api/internal/search-reindex.js";
import { internalPostBodyHtmlRoutes } from "./routes/api/internal/post-body-html.js";
import { internalUploadsRoutes } from "./routes/api/internal/uploads.js";
import { internalWanderRoutes } from "./routes/api/internal/wander.js";
import { wanderApiRoutes } from "./routes/api/wander.js";
import { publicPostsApiRoutes } from "./routes/api/public/posts.js";
import { publicThreadsApiRoutes } from "./routes/api/public/threads.js";
import { publicCollectionsApiRoutes } from "./routes/api/public/collections.js";
import { publicSearchApiRoutes } from "./routes/api/public/search.js";
import { publicMcpApiRoutes } from "./routes/api/public/mcp.js";
import { oauthApiRoutes } from "./routes/api/oauth.js";
import { oauthAuthorizeRoutes } from "./routes/auth/oauth-authorize.js";
import { discoverApiRoutes } from "./routes/api/discover.js";
// Routes - Compose
import { composeRoutes } from "./routes/compose.js";

// Routes - Feed
import { feedRoutes } from "./routes/feed/feed.js";
import { sitemapRoutes } from "./routes/feed/sitemap.js";
import { manifestRoutes } from "./routes/feed/manifest.js";
import { siteSkillRoutes } from "./routes/site-skill.js";
import { agentDiscoveryRoutes } from "./routes/agent-discovery.js";

// Middleware
import { requireAuth } from "./middleware/auth.js";
import { attachSession } from "./middleware/session.js";
import { defaultCacheControl, noStore } from "./middleware/cache-control.js";
import { requireOnboarding } from "./middleware/onboarding.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { prefetchSettings, withConfig } from "./middleware/config.js";
import { viewCounter } from "./middleware/view-counter.js";
import { viewConfirmRoutes } from "./routes/view-confirm.js";
import { secureHeadersMiddleware } from "./middleware/secure-headers.js";
import { apiCors } from "./middleware/cors.js";
import { rejectCrossOriginWrites } from "./middleware/cross-origin.js";

import { getConfiguredSingleSitePathPrefix } from "./lib/env.js";
import { getRuntimeSitePathPrefix } from "./lib/site-resolution.js";
import { getStartupConfigurationErrorPage } from "./lib/startup-config.js";
import { base64ToUint8Array } from "./lib/favicon.js";
import {
  getDefaultJantAppleTouchIconBytes,
  getDefaultJantFaviconIcoBytes,
} from "./lib/jant-branding.js";
import { isAssetPath } from "./lib/asset-path.js";
import { getHostedCanonicalRedirect } from "./lib/hosted-domain.js";
import {
  isSafeInternalRedirect,
  normalizePath,
  redirectTargetHref,
  stripSitePathPrefix,
  toPublicHref,
  withRequestQuery,
} from "./lib/url.js";
import { withConditionalResponse } from "./lib/http-cache.js";
import { withWorkerResponseCache } from "./lib/worker-response-cache.js";
import { createRequestRuntime } from "./runtime/index.js";
import { getInstanceReadiness } from "./runtime/readiness.js";
import { type AppVariables, type HonoApp } from "./types/app-context.js";
import {
  getStoredFileContentSecurityPolicy,
  isPublicStorageKeyAllowed,
} from "./lib/public-storage.js";

export type { AppVariables, HonoApp };

const publicRequestMeta = new WeakMap<
  Request,
  { publicRequestUrl: string; publicPath: string }
>();

function prepareRequestForRouting(
  request: Request,
  sitePathPrefix: string,
): Request | Response {
  const publicUrl = new URL(request.url);
  const publicPath = publicUrl.pathname;

  if (!sitePathPrefix) {
    publicRequestMeta.set(request, {
      publicRequestUrl: publicUrl.toString(),
      publicPath,
    });
    return request;
  }

  const internalPath = stripSitePathPrefix(publicPath, sitePathPrefix);
  if (!internalPath) {
    return new Response("Not Found", { status: 404 });
  }

  const internalUrl = new URL(publicUrl.toString());
  internalUrl.pathname = internalPath;
  const rewrittenRequest = new Request(internalUrl, request);
  publicRequestMeta.set(rewrittenRequest, {
    publicRequestUrl: publicUrl.toString(),
    publicPath,
  });
  return rewrittenRequest;
}

/**
 * Headers every stored file is served with, whole or in part.
 *
 * A stored file answers on the site's own origin, so one that a browser would
 * run as a page, an HTML or SVG file, must not get the site's session or
 * scripts. The sandbox policy gives it a unique origin and no scripts, and
 * `nosniff` stops the browser guessing a more dangerous type than the one
 * stored. Both leave `<img>`, `<video>`, and `<audio>` on a post untouched:
 * they apply only when the file itself is opened.
 */
function storedFileHeaders(object: {
  contentType?: string;
  cacheControl?: string;
  contentDisposition?: string;
}): Headers {
  const contentType = object.contentType || "application/octet-stream";
  const headers = new Headers();
  headers.set("Content-Type", contentType);
  headers.set(
    "Cache-Control",
    object.cacheControl || "public, max-age=31536000, immutable",
  );
  if (object.contentDisposition) {
    headers.set("Content-Disposition", object.contentDisposition);
  }
  headers.set("X-Content-Type-Options", "nosniff");
  const policy = getStoredFileContentSecurityPolicy(contentType);
  if (policy) {
    headers.set("Content-Security-Policy", policy);
  }
  return headers;
}

async function servePublicStorage(
  c: Context<{ Bindings: Bindings; Variables: AppVariables }>,
): Promise<Response> {
  const storage = c.var.storage;
  if (!storage) {
    return c.notFound();
  }

  const storageKey = c.req.path.slice(1);
  if (!isPublicStorageKeyAllowed(storageKey, c.var.currentSite.id)) {
    return c.notFound();
  }

  const rangeHeader = c.req.header("Range");

  if (rangeHeader) {
    const meta = await storage.head(storageKey);
    if (!meta) return c.notFound();

    const totalSize = meta.size;
    if (!totalSize) {
      const full = await storage.get(storageKey);
      if (!full) return c.notFound();
      return new Response(full.body, { headers: storedFileHeaders(full) });
    }

    const match = /^bytes=(\d+)-(\d*)$/.exec(rangeHeader);
    if (!match) {
      return new Response("Invalid Range", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    const start = parseInt(match[1] ?? "0", 10);
    const end = match[2]
      ? Math.min(parseInt(match[2], 10), totalSize - 1)
      : totalSize - 1;

    if (start > end || start >= totalSize) {
      return new Response("Range Not Satisfiable", {
        status: 416,
        headers: { "Content-Range": `bytes */${totalSize}` },
      });
    }

    const rangeObj = await storage.get(storageKey, {
      range: { offset: start, length: end - start + 1 },
    });
    if (!rangeObj) return c.notFound();

    const headers = storedFileHeaders(rangeObj);
    headers.set("Accept-Ranges", "bytes");
    headers.set("Content-Range", `bytes ${start}-${end}/${totalSize}`);
    headers.set("Content-Length", String(end - start + 1));

    return new Response(rangeObj.body, { status: 206, headers });
  }

  const object = await storage.get(storageKey);
  if (!object) {
    return c.notFound();
  }

  const headers = storedFileHeaders(object);
  headers.set("Accept-Ranges", "bytes");
  if (object.size) {
    headers.set("Content-Length", String(object.size));
  }

  return new Response(object.body, { headers });
}

/**
 * Create a Jant application
 *
 * The package's public `createApp` in `index.ts` wraps this and narrows the
 * result to `fetch`; code inside the package that needs the Hono instance
 * imports this one.
 *
 * @returns Hono app instance
 *
 * @example
 * ```typescript
 * import { createApp } from "@jant/core";
 *
 * export default createApp();
 * ```
 */
export function createApp(): HonoApp {
  const app = new Hono<{ Bindings: Bindings; Variables: AppVariables }>();
  const defaultFetch = app.fetch.bind(app);

  app.fetch = async (request, env, executionCtx) => {
    const bindings = env as Bindings | undefined;
    const preparedRequest = prepareRequestForRouting(
      request,
      getConfiguredSingleSitePathPrefix(bindings),
    );
    if (preparedRequest instanceof Response) {
      return preparedRequest;
    }
    // Revalidation sits outside the response cache, so a reader holding the
    // current version is answered from a cache hit as cheaply as from a miss,
    // and a miss still stores the full document on its way out.
    return withConditionalResponse(
      request,
      await withWorkerResponseCache({
        bindings,
        executionCtx,
        request,
        next: () =>
          Promise.resolve(
            defaultFetch(preparedRequest, bindings, executionCtx),
          ),
      }),
    );
  };

  // Global error handler: maps DomainError → HTTP responses
  app.onError(errorHandler);
  app.notFound(notFoundHandler);

  // Instance health checks must bypass hosted site resolution so container
  // health probes keep working in host-based mode before any site matches.
  app.get("/healthz", (c) => c.json({ status: "ok" }));
  app.get("/readyz", async (c) => {
    const readiness = await getInstanceReadiness(c.env);
    return c.json(readiness, readiness.status === "ok" ? 200 : 503);
  });

  // Lightweight init — no DB queries
  app.use("*", async (c, next) => {
    const publicMeta = publicRequestMeta.get(c.req.raw);
    const publicRequestUrl = publicMeta?.publicRequestUrl ?? c.req.url;
    const publicPath =
      publicMeta?.publicPath ?? new URL(publicRequestUrl).pathname;
    c.set("publicRequestUrl", publicRequestUrl);
    c.set("publicPath", publicPath);

    const startupConfigError = getStartupConfigurationErrorPage(c.env);
    if (startupConfigError) {
      return c.html(startupConfigError, 500);
    }
    const runtime = await createRequestRuntime(
      c.env,
      publicRequestUrl,
      c.req.raw,
    );
    c.set("services", runtime.services);
    c.set("servicesForSite", runtime.servicesForSite);
    c.set("hostedHandoff", runtime.hostedHandoff);
    c.set("storage", runtime.storage);
    c.set("auth", runtime.auth);
    c.set("currentSite", runtime.currentSite);
    c.set("currentSiteDomain", runtime.currentSiteDomain);
    c.set("rateLimiter", runtime.rateLimiter);

    await next();
  });

  // Before any route that writes: a signed-in browser's cookie must not be
  // usable from another site's page (see middleware/cross-origin.ts).
  app.use("*", rejectCrossOriginWrites());

  // Populate c.var.session / c.var.isAuthenticated once per request so
  // downstream handlers don't each call auth.api.getSession themselves.
  app.use("*", attachSession());

  // Default every response without an explicit Cache-Control: `private,
  // no-cache` for an anonymous reader, `private, no-store` once signed in.
  // Jant pages are auth-variant, so a shared/CDN cache must never store them
  // — that is what `private` is for in both — while a reader's own browser
  // keeps the page and its back/forward cache. Routes serving genuinely public
  // resources (media, feeds, sitemaps, favicons) set their own Cache-Control
  // and are untouched.
  app.use("*", defaultCacheControl());

  // Credential surfaces override that default. Each of these is served to
  // someone with no session yet, so the anonymous branch above would let the
  // browser keep it — and its URL — on disk: a reset link's one-time token, a
  // sign-in form, an SSO handoff. One list rather than a `use()` beside each
  // route group, because it has to be registered up here anyway: `/api/auth/*`
  // ends in a terminal handler that never yields, so a middleware registered
  // after it never runs. The handlers themselves live under "Auth routes"
  // below and in `app.all("/api/auth/*")`; a new one belongs in both places.
  for (const path of [
    "/setup",
    "/signin",
    "/signout",
    "/reset",
    "/__sso",
    "/__dev/login",
    "/_/oauth/*",
    "/api/oauth/*",
    "/api/auth/*",
  ]) {
    app.use(path, noStore());
  }

  app.use("*", async (c, next) => {
    const redirectUrl = await getHostedCanonicalRedirect({
      currentSite: c.var.currentSite,
      currentSiteDomain: c.var.currentSiteDomain,
      publicRequestUrl: c.var.publicRequestUrl,
      services: c.var.services,
    });
    if (redirectUrl) {
      return c.redirect(redirectUrl, 308);
    }

    await next();
  });

  // Security headers (CSP, X-Frame-Options, etc.)
  app.use("*", secureHeadersMiddleware());

  // CORS for cross-origin API access (controlled by CORS_ORIGINS env var)
  app.use("/api/*", apiCors());

  // --- Routes that don't need config/theme ---

  app.route("/", hostedDomainCheckRoutes);
  app.route("/api/attachments", attachmentsApiRoutes);
  app.route("/api/internal/api-tokens", internalApiTokensRoutes);
  app.route("/api/internal/sites", internalSitesRoutes);
  app.route("/api/internal/search/reindex", internalSearchReindexRoutes);
  app.route("/api/internal/posts/body-html", internalPostBodyHtmlRoutes);
  app.route("/api/internal/uploads", internalUploadsRoutes);
  app.route("/api/internal/wander", internalWanderRoutes);
  app.route("/api/github-sync", githubSyncWebhookRoutes);
  app.route("/api/telegram", telegramWebhookRoutes);

  // Public storage proxy for the current `media/{siteId}/...` layout.
  // `/sites/*` remains readable for older stored keys during migration.
  // Supports HTTP Range requests for seekable audio/video playback.
  app.get("/media/*", servePublicStorage);
  app.get("/sites/*", servePublicStorage);

  // better-auth handler. Its password sign-in counts against the same limits
  // as `/signin`; the limiter reads the site's config, which the routes up
  // here otherwise go without.
  app.post("/api/auth/sign-in/email", withConfig(), limitApiSignin);
  app.all("/api/auth/*", async (c) => {
    return c.var.auth.handler(c.req.raw);
  });

  // Favicon routes - serve from DB settings (small files, avoids R2 round-trip)
  app.get("/favicon.ico", async (c) => {
    const data = await c.var.services.settings.get("SITE_FAVICON_ICO");
    if (!data) {
      return new Response(getDefaultJantFaviconIcoBytes(), {
        headers: {
          "Content-Type": "image/x-icon",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    return new Response(base64ToUint8Array(data), {
      headers: {
        "Content-Type": "image/x-icon",
        "Cache-Control": "public, max-age=86400",
      },
    });
  });

  app.get("/apple-touch-icon.png", async (c) => {
    const storage = c.var.storage;
    const storageKey = await c.var.services.settings.get(
      "SITE_FAVICON_APPLE_TOUCH",
    );
    if (!storage || !storageKey) {
      return new Response(getDefaultJantAppleTouchIconBytes(), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    const object = await storage.get(storageKey);
    if (!object) {
      return new Response(getDefaultJantAppleTouchIconBytes(), {
        headers: {
          "Content-Type": "image/png",
          "Cache-Control": "public, max-age=86400",
        },
      });
    }

    return new Response(object.body, {
      headers: {
        "Content-Type": "image/png",
        "Cache-Control": "public, max-age=86400",
      },
    });
  });

  // --- Middleware for all remaining routes ---

  // Every route below renders with the site's settings. Start reading them
  // now, so the read shares a round trip with the stored-redirect lookup
  // below rather than following it; the onboarding gate and `withConfig()`
  // both take this one read.
  app.use("*", prefetchSettings());

  // Onboarding gate — redirect to /setup if not yet initialized
  app.use("*", requireOnboarding());

  // Trailing slash redirect (redirect /foo/ to /foo). Leading slashes and
  // backslashes collapse too: `//evil.com/` must become `/evil.com`, never
  // the protocol-relative `//evil.com` a browser would follow off-site.
  // Anything but a read gets 308, which keeps the method and body: after a
  // 301, clients resend `POST /api/posts/` as a GET, list the posts with a
  // 200, and create nothing.
  app.use("*", async (c, next) => {
    const path = c.var.publicPath;
    if (path !== "/" && path.endsWith("/")) {
      const target = `/${path.replace(/^[/\\]+/, "").replace(/\/+$/, "")}`;
      if (isSafeInternalRedirect(target)) {
        const { search } = new URL(c.var.publicRequestUrl);
        const isRead = c.req.method === "GET" || c.req.method === "HEAD";
        return c.redirect(target + search, isRead ? 301 : 308);
      }
    }
    await next();
  });

  // Redirect middleware — only handles redirect-type custom URLs.
  //
  // The lookup it needs is the same `path_registry` read the catch-all route
  // makes to resolve a post or collection, so the record is stashed on the
  // context and that route reuses it instead of asking again. Nothing between
  // here and the route writes to the registry, so the record cannot go stale
  // within the request.
  app.use("*", async (c, next) => {
    const path = new URL(c.req.url).pathname;
    // Skip redirect lookup for fixed machine routes and static assets.
    if (
      path.startsWith("/api/") ||
      path === "/skill.md" ||
      path.startsWith("/.well-known/") ||
      path.startsWith("/_/") ||
      isAssetPath(path)
    ) {
      return next();
    }

    const storedPath = normalizePath(path);
    const record = await c.var.services.paths.resolve(storedPath);
    c.set("pathLookup", { path: storedPath, record });

    if (record?.kind === "redirect" && record.redirectToPath) {
      // toPublicHref leaves an http(s) target as it is and prefixes a path.
      return c.redirect(
        withRequestQuery(
          toPublicHref(
            redirectTargetHref(record.redirectToPath),
            getRuntimeSitePathPrefix({
              env: c.env,
              currentSiteDomain: c.var.currentSiteDomain,
            }),
          ),
          c.req.url,
        ),
        record.redirectType ?? 301,
      );
    }

    await next();
  });

  // Config + i18n — loads settings, resolves config/theme
  app.use("*", withConfig());
  app.use("*", i18nMiddleware());

  // Page views: the page routes below name what they rendered
  // (`c.var.viewTarget`), this marks the response with a view token, and
  // `/_/seen` counts the view once the browser confirms it. Needs the
  // config above for the stats switch.
  app.use("*", viewCounter());

  // --- Routes that need config ---

  // Public machine-readable site guide and agent discovery endpoints
  app.route("/", siteSkillRoutes);
  app.route("/", agentDiscoveryRoutes);

  // API Routes
  app.route("/api/public/posts", publicPostsApiRoutes);
  app.route("/api/public/threads", publicThreadsApiRoutes);
  app.route("/api/public/collections", publicCollectionsApiRoutes);
  app.route("/api/public/search", publicSearchApiRoutes);
  app.route("/api/public/mcp", publicMcpApiRoutes);
  app.route("/api/oauth", oauthApiRoutes);
  app.route("/api/discover", discoverApiRoutes);
  app.route("/api/posts", postsApiRoutes);
  app.route("/api/threads", threadsApiRoutes);
  app.route("/api/nav-items", navItemsApiRoutes);
  app.route("/api/collections", collectionsApiRoutes);
  app.route("/api/smart-collections", smartCollectionsApiRoutes);
  app.route("/api/settings", settingsApiRoutes);
  app.route("/api/custom-urls", customUrlsApiRoutes);
  app.route("/api/export", exportApiRoutes);
  app.route("/api/github-sync", githubSyncAdminRoutes);
  app.route("/api/wander", wanderApiRoutes);

  // Auth routes. Their paths are also listed in the `noStore()` block above,
  // which is what keeps a credential page out of the browser's disk cache.
  app.route("/", setupRoutes);
  app.route("/", signinRoutes);
  app.route("/", resetRoutes);
  app.route("/", devAuthRoutes);
  app.route("/", hostedSsoRoutes);

  // Settings routes (protected)
  app.use("/settings/*", requireAuth());
  app.use("/settings", requireAuth());
  app.route("/settings/custom-urls", customUrlsRoutes);
  app.route("/settings", settingsRoutes);

  // Protected API routes
  app.route("/api/upload", uploadApiRoutes);
  app.route("/api/media", mediaApiRoutes);
  app.route("/api/uploads", uploadsApiRoutes);
  app.route("/api/search", searchApiRoutes);
  app.route("/api/palette", paletteApiRoutes);
  app.route("/api/mcp", mcpApiRoutes);

  // Compose route (auth enforced in route middleware)
  app.route("/compose", composeRoutes);

  // Feed routes
  app.route("/feed", feedRoutes);
  app.route("/", sitemapRoutes);
  app.route("/", manifestRoutes);

  // Frontend routes
  app.route("/search", searchRoutes);
  app.route("/", newPostRoutes);
  app.route("/archive", archiveRoutes);
  app.route("/featured", featuredRoutes);
  app.route("/wander", wanderRoutes);
  app.route("/subscribe", subscribeRoutes);
  app.route("/latest", latestRoutes);
  app.route("/", partialPageRoutes);
  app.route("/_", viewConfirmRoutes);
  app.route("/_", brandRoutes);
  app.route("/_", themeSampleRoutes);
  app.route("/_", oauthAuthorizeRoutes);
  app.route("/collections", collectionsPageRoutes);
  app.route("/collections", collectionRoutes);
  app.route("/", homeRoutes);

  // Per-language views of every surface above. Mounted here on purpose: after
  // the static route groups, so `/archive` is the archive rather than a
  // language named "archive", and before the catch-all, so `/en` is a language
  // view rather than a lookup for a post whose slug is "en".
  app.route("/:lang", languageRoutes);

  // Custom page catch-all (must be last)
  app.route("/", pageRoutes);

  return app;
}
