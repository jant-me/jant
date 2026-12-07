/**
 * Search API Routes
 */

import { Hono } from "hono";
import type { Bindings } from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import { ValidationError, ExternalServiceError } from "../../lib/errors.js";
import { runApiPostSearch } from "../../lib/api-search.js";
import { SearchPostsQuerySchema } from "../../lib/schemas.js";
import { requireAuthApi } from "../../middleware/auth.js";
import { validate } from "../../middleware/validate.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

export const searchApiRoutes = new Hono<Env>();

// The author's search, like the rest of the author API: readers search on the
// `/search` page, which is where the per-client search limit applies.
searchApiRoutes.use("*", requireAuthApi());

// Search posts
searchApiRoutes.get(
  "/",
  validate("query", SearchPostsQuerySchema),
  async (c) => {
    const input = c.req.valid("query");

    try {
      return c.json(await runApiPostSearch(c.var, input, { asAuthor: true }));
    } catch (err) {
      if (err instanceof ValidationError) throw err;
      // eslint-disable-next-line no-console -- Error logging is intentional
      console.error("Search error:", err);
      throw new ExternalServiceError("Search failed");
    }
  },
);
