import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireInternalAdminApi } from "../../../middleware/auth.js";
import { ConflictError, NotFoundError } from "../../../lib/errors.js";
import { parseValidated, readJsonBody } from "../../../lib/schemas.js";
import { rebuildPostBodyHtmlWithRuntimeSettings } from "../../../services/post.js";
import { now } from "../../../lib/time.js";
import { normalizeTimeZone } from "../../../lib/timezones.js";
import {
  formatDayKey,
  formatHourKey,
  isDayKey,
} from "../../../lib/view-counting.js";
import {
  getConfiguredStorageDriver,
  getSiteResolutionMode,
} from "../../../lib/env.js";
import { createEmbeddingProvider } from "../../../lib/embedding.js";
import type { Bindings } from "../../../types.js";
import type { AppVariables } from "../../../types/app-context.js";
import { RebuildPostBodyHtmlSchema } from "./post-body-html.js";
import { requireStorage } from "../../../lib/storage.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

const ManagedSiteKeySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3)
  .max(40)
  .regex(
    /^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])?$/,
    "Site key must use lowercase letters, numbers, or hyphens.",
  );

const SiteKeyAvailabilityQuerySchema = z.object({
  key: ManagedSiteKeySchema,
});

const CreateManagedSiteSchema = z.object({
  key: ManagedSiteKeySchema,
  primaryHost: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(255)
    .regex(
      /^(?=.{1,255}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
      "Primary host must be a valid hostname.",
    ),
  siteName: z.string().trim().min(1).max(120),
  siteLanguage: z.string().trim().max(35).optional(),
  timeZone: z.string().trim().max(100).optional(),
  idempotencyKey: z.string().trim().min(1).max(128).optional(),
});

const SitePostCountsSchema = z.object({
  siteIds: z.array(z.string().trim().min(1)).max(200),
});

const SiteActivitySchema = z.object({
  siteIds: z.array(z.string().trim().min(1)).max(200),
  today: z
    .string()
    .trim()
    .refine(isDayKey, "today must be a YYYY-MM-DD day key.")
    .optional(),
});

const FleetStatsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(30).default(30),
  today: z
    .string()
    .trim()
    .refine(isDayKey, "today must be a YYYY-MM-DD day key.")
    .optional(),
  sinceTimestamp: z.coerce.number().int().nonnegative().optional(),
  untilTimestamp: z.coerce.number().int().nonnegative().optional(),
});

const SiteStatsQuerySchema = z.object({
  days: z.coerce
    .number()
    .int()
    .refine((value) => value === 1 || value === 7 || value === 30, {
      message: "days must be 1, 7, or 30.",
    })
    .default(30),
});

const CleanupSiteUploadsSchema = z.object({
  limit: z.number().int().positive().max(500).optional(),
});

const IndexSiteWanderSchema = z.object({
  limit: z.number().int().min(1).max(50).optional(),
  rebuild: z.boolean().optional(),
  force: z.boolean().optional(),
});

const ManagedSiteDomainSchema = z.object({
  host: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(255)
    .regex(
      /^(?=.{1,255}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
      "Domain host must be a valid hostname.",
    ),
  makePrimary: z.boolean().optional(),
});

const RenameManagedSiteSchema = z.object({
  key: ManagedSiteKeySchema,
  primaryHost: z
    .string()
    .trim()
    .toLowerCase()
    .min(1)
    .max(255)
    .regex(
      /^(?=.{1,255}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
      "Primary host must be a valid hostname.",
    ),
});

export const internalSitesRoutes = new Hono<Env>();

function assertHostBasedMode(env: Bindings) {
  if (getSiteResolutionMode(env) !== "host-based") {
    throw new ConflictError(
      "Site provisioning is only available in host-based mode.",
    );
  }
}

internalSitesRoutes.post("/", requireInternalAdminApi(), async (c) => {
  assertHostBasedMode(c.env);

  const body = parseValidated(CreateManagedSiteSchema, await readJsonBody(c));
  const result = await c.var.services.siteAdmin.createManagedSite(body);

  return c.json(
    {
      primaryHost: result.domain.host,
      siteId: result.site.id,
      status: result.site.status,
    },
    201,
  );
});

internalSitesRoutes.get(
  "/availability",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const query = parseValidated(SiteKeyAvailabilityQuerySchema, {
      key: c.req.query("key") ?? "",
    });
    const result = await c.var.services.siteAdmin.isManagedSiteKeyAvailable(
      query.key,
    );

    return c.json(result);
  },
);

internalSitesRoutes.post(
  "/post-counts",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const body = parseValidated(SitePostCountsSchema, await readJsonBody(c));
    const counts = await c.var.services.siteAdmin.getManagedSitePostCounts(
      body.siteIds,
    );

    return c.json({ counts });
  },
);

internalSitesRoutes.post("/activity", requireInternalAdminApi(), async (c) => {
  assertHostBasedMode(c.env);

  const body = parseValidated(SiteActivitySchema, await readJsonBody(c));
  const activity = await c.var.services.siteAdmin.getManagedSiteActivity(
    body.siteIds,
    body.today ? { today: body.today } : undefined,
  );

  return c.json({ activity });
});

internalSitesRoutes.get(
  "/stats/fleet",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const query = parseValidated(FleetStatsQuerySchema, {
      days: c.req.query("days") ?? 30,
      today: c.req.query("today") || undefined,
      sinceTimestamp: c.req.query("sinceTimestamp") || undefined,
      untilTimestamp: c.req.query("untilTimestamp") || undefined,
    });
    const today = query.today ?? formatDayKey(now(), "UTC");
    const overview = await c.var.services.siteAdmin.getFleetStatsOverview({
      days: query.days,
      today,
      ...(query.sinceTimestamp !== undefined
        ? { sinceTimestamp: query.sinceTimestamp }
        : {}),
      ...(query.untilTimestamp !== undefined
        ? { untilTimestamp: query.untilTimestamp }
        : {}),
    });

    return c.json(overview);
  },
);

internalSitesRoutes.get(
  "/:siteId/stats",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const query = parseValidated(SiteStatsQuerySchema, {
      days: c.req.query("days") ?? 30,
    });
    const services = await servicesForNamedSite(c);
    const idOrKey = c.req.param("siteId");
    const site = idOrKey
      ? await c.var.services.site.getByIdOrKey(idOrKey)
      : null;
    if (!site) throw new NotFoundError("Site");

    const statsEnabledRaw = await services.settings.get("STATS_ENABLED");
    const statsEnabled = statsEnabledRaw !== "false";
    const timeZoneRaw = await services.settings.get("TIME_ZONE");
    const timeZone = normalizeTimeZone(timeZoneRaw ?? "UTC") ?? "UTC";

    if (!statsEnabled) {
      return c.json({
        overview: null,
        siteId: site.id,
        statsEnabled: false,
        timeZone,
      });
    }

    const currentUnix = now();
    const overview = await services.stats.getOverview({
      days: query.days,
      today: formatDayKey(currentUnix, timeZone),
      hour: formatHourKey(currentUnix, timeZone),
    });

    return c.json({
      overview,
      siteId: site.id,
      statsEnabled: true,
      timeZone,
    });
  },
);

internalSitesRoutes.delete("/:siteId", requireInternalAdminApi(), async (c) => {
  assertHostBasedMode(c.env);

  await c.var.services.siteAdmin.deleteManagedSite(c.req.param("siteId"), {
    storage: c.var.storage,
  });

  return c.body(null, 204);
});

internalSitesRoutes.get(
  "/:siteId/media-usage",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const usage = await c.var.services.siteAdmin.getManagedSiteMediaUsage(
      c.req.param("siteId"),
    );

    return c.json(usage);
  },
);

// Clean up a single managed site's expired upload sessions and due trash
// objects. Invoked per-site by the hosted control plane's scheduled
// maintenance. Self-hosted operators use the host-scoped
// `POST /api/internal/uploads/cleanup` route / `jant uploads cleanup` CLI
// instead.
internalSitesRoutes.post(
  "/:siteId/uploads/cleanup",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const storage = requireStorage(c.var.storage);

    const contentType = c.req.header("Content-Type") || "";
    const rawBody = contentType.includes("application/json")
      ? await c.req.json().catch(() => ({}))
      : {};
    const body = parseValidated(CleanupSiteUploadsSchema, rawBody);

    const services = await servicesForNamedSite(c);
    const result = await services.uploads.cleanupExpired({
      storage,
      storageDriver: getConfiguredStorageDriver(c.env),
      limit: body.limit,
    });

    return c.json(result);
  },
);

// Advance semantic indexing for one managed site. Invoked per-site by the
// hosted control plane's scheduled maintenance, mirroring uploads/cleanup.
internalSitesRoutes.post(
  "/:siteId/wander/index",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const provider = createEmbeddingProvider(c.env);
    if (!provider) {
      return c.json({ error: "Embedding provider is not configured" }, 400);
    }

    const contentType = c.req.header("Content-Type") || "";
    const rawBody = contentType.includes("application/json")
      ? await c.req.json().catch(() => ({}))
      : {};
    const body = parseValidated(IndexSiteWanderSchema, rawBody);

    const services = await servicesForNamedSite(c);
    const wanderAccess = (
      (await services.settings.get("WANDER_ACCESS")) ?? ""
    ).trim();
    if (wanderAccess === "off" && !body.force) {
      return c.json({ skipped: true, reason: "wander_disabled" });
    }
    const multilingualEnabled =
      (await services.settings.get("MULTILINGUAL_ENABLED")) === "true";
    const result = await services.wander.indexBatch(provider, {
      limit: body.limit ?? 20,
      rebuild: body.rebuild ?? false,
      multilingualEnabled,
    });

    return c.json(result);
  },
);

/**
 * The services for the site the `:siteId` parameter names, by TypeID or key,
 * as the database commands' `--site` takes it. A site that doesn't exist
 * answers 404 rather than running the operation against an empty one.
 */
async function servicesForNamedSite(c: Context<Env>) {
  const idOrKey = c.req.param("siteId");
  const site = idOrKey ? await c.var.services.site.getByIdOrKey(idOrKey) : null;
  if (!site) throw new NotFoundError("Site");
  return c.var.servicesForSite(site.id);
}

// Rebuild one managed site's materialized body HTML projection. Hosted fleet
// orchestration stays in the control plane; core never silently widens a
// content-facing operation to every tenant.
internalSitesRoutes.post(
  "/:siteId/posts/body-html/rebuild",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const contentType = c.req.header("Content-Type") || "";
    const rawBody = contentType.includes("application/json")
      ? await c.req.json().catch(() => ({}))
      : {};
    const body = parseValidated(RebuildPostBodyHtmlSchema, rawBody);
    const services = await servicesForNamedSite(c);

    return c.json(
      await rebuildPostBodyHtmlWithRuntimeSettings(services, c.env, body),
    );
  },
);

internalSitesRoutes.get(
  "/:siteId/export",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);

    const archive = await c.var.services.siteAdmin.exportManagedSite(
      c.req.param("siteId"),
      {
        env: c.env,
        storage: c.var.storage,
      },
    );

    return new Response(archive.zip, {
      headers: {
        "Content-Disposition": `attachment; filename="${archive.filename}"`,
        "Content-Type": "application/zip",
      },
    });
  },
);

internalSitesRoutes.post(
  "/:siteId/suspend",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const site = await c.var.services.siteAdmin.suspendManagedSite(
      c.req.param("siteId"),
    );

    return c.json({
      siteId: site.id,
      status: site.status,
    });
  },
);

internalSitesRoutes.post(
  "/:siteId/resume",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const site = await c.var.services.siteAdmin.resumeManagedSite(
      c.req.param("siteId"),
    );

    return c.json({
      siteId: site.id,
      status: site.status,
    });
  },
);

internalSitesRoutes.post(
  "/:siteId/rename",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const body = parseValidated(RenameManagedSiteSchema, await readJsonBody(c));
    const result = await c.var.services.siteAdmin.renameManagedSite(
      c.req.param("siteId"),
      body,
    );

    return c.json({
      primaryHost: result.domain.host,
      siteId: result.site.id,
      status: result.site.status,
    });
  },
);

internalSitesRoutes.get(
  "/:siteId/domains",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const domains = await c.var.services.siteAdmin.listManagedSiteDomains(
      c.req.param("siteId"),
    );

    return c.json({
      domains: domains.map((domain) => ({
        host: domain.host,
        id: domain.id,
        kind: domain.kind,
        redirectToPrimary: domain.redirectToPrimary,
      })),
    });
  },
);

internalSitesRoutes.post(
  "/:siteId/domains",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const body = parseValidated(ManagedSiteDomainSchema, await readJsonBody(c));
    const domains = await c.var.services.siteAdmin.addManagedSiteDomain(
      c.req.param("siteId"),
      body,
    );

    return c.json(
      {
        domains: domains.map((domain) => ({
          host: domain.host,
          id: domain.id,
          kind: domain.kind,
          redirectToPrimary: domain.redirectToPrimary,
        })),
      },
      201,
    );
  },
);

internalSitesRoutes.post(
  "/:siteId/domains/:domainId/primary",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const domains = await c.var.services.siteAdmin.setManagedSitePrimaryDomain(
      c.req.param("siteId"),
      c.req.param("domainId"),
    );

    return c.json({
      domains: domains.map((domain) => ({
        host: domain.host,
        id: domain.id,
        kind: domain.kind,
        redirectToPrimary: domain.redirectToPrimary,
      })),
    });
  },
);

const ManagedSiteDomainRedirectSchema = z.object({
  redirectToPrimary: z.boolean(),
});

internalSitesRoutes.post(
  "/:siteId/domains/:domainId/redirect",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const body = parseValidated(
      ManagedSiteDomainRedirectSchema,
      await readJsonBody(c),
    );
    const domains = await c.var.services.siteAdmin.setManagedSiteDomainRedirect(
      c.req.param("siteId"),
      c.req.param("domainId"),
      body.redirectToPrimary,
    );

    return c.json({
      domains: domains.map((domain) => ({
        host: domain.host,
        id: domain.id,
        kind: domain.kind,
        redirectToPrimary: domain.redirectToPrimary,
      })),
    });
  },
);

internalSitesRoutes.delete(
  "/:siteId/domains/:domainId",
  requireInternalAdminApi(),
  async (c) => {
    assertHostBasedMode(c.env);
    const domains = await c.var.services.siteAdmin.deleteManagedSiteDomain(
      c.req.param("siteId"),
      c.req.param("domainId"),
    );

    return c.json({
      domains: domains.map((domain) => ({
        host: domain.host,
        id: domain.id,
        kind: domain.kind,
        redirectToPrimary: domain.redirectToPrimary,
      })),
    });
  },
);
