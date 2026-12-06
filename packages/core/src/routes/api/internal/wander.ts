/**
 * Internal Wander Indexing Route
 *
 * Host-scoped endpoint for self-hosted operators or external cron runners to
 * advance semantic indexing in batches without touching public routes.
 */

import { Hono } from "hono";
import { z } from "zod";
import { requireInternalAdminApi } from "../../../middleware/auth.js";
import { createEmbeddingProvider } from "../../../lib/embedding.js";
import { parseValidated } from "../../../lib/schemas.js";
import type { Bindings } from "../../../types.js";
import type { AppVariables } from "../../../types/app-context.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

const IndexWanderSchema = z.object({
  limit: z.number().int().min(1).max(50).optional(),
  rebuild: z.boolean().optional(),
  force: z.boolean().optional(),
});

export const internalWanderRoutes = new Hono<Env>();

internalWanderRoutes.post("/index", requireInternalAdminApi(), async (c) => {
  const provider = createEmbeddingProvider(c.env);
  if (!provider) {
    return c.json({ error: "Embedding provider is not configured" }, 400);
  }

  const contentType = c.req.header("Content-Type") || "";
  const rawBody = contentType.includes("application/json")
    ? await c.req.json().catch(() => ({}))
    : {};
  const body = parseValidated(IndexWanderSchema, rawBody);

  const wanderAccess = (
    (await c.var.services.settings.get("WANDER_ACCESS")) ?? ""
  ).trim();
  if (wanderAccess === "off" && !body.force) {
    return c.json({ skipped: true, reason: "wander_disabled" });
  }

  const multilingualEnabled =
    (await c.var.services.settings.get("MULTILINGUAL_ENABLED")) === "true";

  const result = await c.var.services.wander.indexBatch(provider, {
    limit: body.limit ?? 20,
    rebuild: body.rebuild ?? false,
    multilingualEnabled,
  });

  return c.json(result);
});
