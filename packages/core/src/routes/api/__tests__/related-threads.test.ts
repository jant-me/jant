import { describe, expect, it } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import type { EmbeddingProvider } from "../../../lib/embedding.js";
import { threadsApiRoutes } from "../threads.js";
import { publicThreadsApiRoutes } from "../public/threads.js";
import { publicSearchApiRoutes } from "../public/search.js";
import { mcpApiRoutes } from "../mcp.js";
import { publicMcpApiRoutes } from "../public/mcp.js";

function makeMockProvider(
  vectors: Record<string, number[]>,
): EmbeddingProvider {
  return {
    model: "test-embed-v1",
    async embed(texts) {
      return texts.map((text) => {
        for (const [needle, vec] of Object.entries(vectors)) {
          if (text.includes(needle)) return vec;
        }
        return [0, 0, 0, 1];
      });
    },
  };
}

async function setup(
  options: {
    authenticated?: boolean;
    wanderAccess?: "off" | "author" | "everyone";
    providerConfigured?: boolean;
    publicApiEnabled?: boolean;
  } = {},
) {
  const testApp = createTestApp({
    authenticated: options.authenticated ?? true,
    fts: true,
    env:
      (options.providerConfigured ?? true)
        ? { EMBEDDING_BASE_URL: "https://embeddings.example.com/v1" }
        : undefined,
  });
  if (options.wanderAccess) {
    await testApp.services.settings.set("WANDER_ACCESS", options.wanderAccess);
  }
  if (options.publicApiEnabled === false) {
    await testApp.services.settings.set("PUBLIC_API_ENABLED", "false");
  }
  testApp.app.route("/api/threads", threadsApiRoutes);
  testApp.app.route("/api/public/threads", publicThreadsApiRoutes);
  testApp.app.route("/api/public/search", publicSearchApiRoutes);
  testApp.app.route("/api/mcp", mcpApiRoutes);
  testApp.app.route("/api/public/mcp", publicMcpApiRoutes);
  return testApp;
}

describe("Related Threads API & MCP + Public Search filters", () => {
  const provider = makeMockProvider({
    "anchor-topic": [1, 0, 0, 0],
    "close-public": [0.95, 0.31, 0, 0],
    "mid-public": [0.75, 0.66, 0, 0],
    "close-private": [0.98, 0.2, 0, 0],
    "unrelated-topic": [0, 0, 1, 0],
  });

  async function seedIndexedThreads(
    services: ReturnType<typeof createTestApp>["services"],
  ) {
    const anchor = await services.posts.create({
      format: "note",
      title: "Anchor note",
      slug: "anchor-note",
      bodyMarkdown: "Notes about anchor-topic and systems.",
    });
    const closePublic = await services.posts.create({
      format: "note",
      title: "Close public",
      slug: "close-public",
      bodyMarkdown: "Thoughts on close-public patterns.",
    });
    const midPublic = await services.posts.create({
      format: "quote",
      title: "Mid author",
      slug: "mid-public",
      quoteText: "A quote on mid-public craft.",
    });
    const closePrivate = await services.posts.create({
      format: "note",
      title: "Close private",
      slug: "close-private",
      visibility: "private",
      bodyMarkdown: "Private reflections on close-private ideas.",
    });
    const unrelated = await services.posts.create({
      format: "note",
      title: "Unrelated",
      slug: "unrelated",
      bodyMarkdown: "Something about unrelated-topic gardening.",
    });

    await services.wander.indexBatch(provider, { limit: 20 });
    return { anchor, closePublic, midPublic, closePrivate, unrelated };
  }

  it("returns normalized scores and public-only neighbors from GET /api/public/threads/:slug/related", async () => {
    const { app, services } = await setup({ authenticated: false });
    const { closePublic, midPublic, closePrivate } =
      await seedIndexedThreads(services);

    const res = await app.request(
      "/api/public/threads/anchor-note/related?limit=10&content=markdown",
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      related: Array<{
        thread: {
          id: string;
          root: { bodyMarkdown?: string; permalink: string };
        };
        score: number;
      }>;
    };

    expect(body.related.map((r) => r.thread.id)).toEqual([
      closePublic.id,
      midPublic.id,
    ]);
    expect(
      body.related.find((r) => r.thread.id === closePrivate.id),
    ).toBeUndefined();
    expect(body.related[0]?.score).toBeGreaterThan(0.9);
    expect(body.related[0]?.score).toBeLessThanOrEqual(1);
    expect(body.related[0]?.score).toBeGreaterThan(body.related[1]?.score ?? 0);
    expect(body.related[0]?.thread.root.bodyMarkdown).toContain("close-public");
    expect(body.related[0]?.thread.root.permalink).toBe("/close-public");

    // Respects limit
    const limited = (await (
      await app.request("/api/public/threads/anchor-note/related?limit=1")
    ).json()) as { related: unknown[] };
    expect(limited.related).toHaveLength(1);

    // 404 on private thread slug
    const privateRes = await app.request(
      "/api/public/threads/close-private/related",
    );
    expect(privateRes.status).toBe(404);
  });

  it("includes private neighbors for the author on GET /api/threads/:id/related", async () => {
    const { app, services } = await setup({ authenticated: true });
    const { anchor, closePublic, midPublic, closePrivate } =
      await seedIndexedThreads(services);

    const res = await app.request(
      `/api/threads/${anchor.id}/related?limit=10&content=markdown`,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      related: Array<{
        thread: {
          id: string;
          root: { visibility: string; bodyMarkdown?: string };
        };
        score: number;
      }>;
    };

    expect(body.related.map((r) => r.thread.id)).toEqual([
      closePrivate.id,
      closePublic.id,
      midPublic.id,
    ]);
    expect(body.related[0]?.thread.root.visibility).toBe("private");
    expect(body.related[0]?.thread.root.bodyMarkdown).toContain(
      "close-private",
    );
  });

  it("returns empty related list when Wander access does not allow the viewer", async () => {
    const { app, services } = await setup({
      authenticated: false,
      wanderAccess: "author",
    });
    await seedIndexedThreads(services);

    const res = await app.request("/api/public/threads/anchor-note/related");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ related: [] });
  });

  it("exposes jant_threads_related and jant_public_thread_related via MCP", async () => {
    const { app, services } = await setup({ authenticated: true });
    const { anchor, closePublic, midPublic, closePrivate } =
      await seedIndexedThreads(services);

    const callMcp = async (
      endpoint: string,
      name: string,
      args: Record<string, unknown>,
    ) => {
      const res = await app.request(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "MCP-Protocol-Version": "2025-06-18",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        }),
      });
      expect(res.status).toBe(200);
      const json = (await res.json()) as {
        result: { structuredContent: Record<string, unknown> };
      };
      return json.result.structuredContent;
    };

    const publicRelated = (await callMcp(
      "/api/public/mcp",
      "jant_public_thread_related",
      { slug: "anchor-note", limit: 5 },
    )) as {
      related: Array<{
        thread: { id: string; root: { bodyMarkdown?: string } };
        score: number;
      }>;
    };
    expect(publicRelated.related.map((r) => r.thread.id)).toEqual([
      closePublic.id,
      midPublic.id,
    ]);
    expect(publicRelated.related[0]?.thread.root.bodyMarkdown).toContain(
      "close-public",
    );

    const authorRelated = (await callMcp("/api/mcp", "jant_threads_related", {
      id: anchor.id,
      limit: 5,
      content: "markdown",
    })) as { related: Array<{ thread: { id: string }; score: number }> };
    expect(authorRelated.related.map((r) => r.thread.id)).toEqual([
      closePrivate.id,
      closePublic.id,
      midPublic.id,
    ]);
  });

  it("supports format, lang, and collection filters on /api/public/search and jant_public_posts_search", async () => {
    const { app, services } = await setup({ authenticated: false });
    const craft = await services.collections.create({
      title: "Craft",
      slug: "craft",
    });

    const noteEn = await services.posts.create({
      format: "note",
      language: "en",
      bodyMarkdown: "Notebook craft in English.",
    });
    const quoteZh = await services.posts.create({
      format: "quote",
      language: "zh-Hans",
      title: "Author",
      quoteText: "Notebook craft in Chinese.",
    });
    await services.collections.addThread(craft.id, quoteZh.id);

    const httpRes = await app.request(
      "/api/public/search?q=Notebook&format=note&lang=en",
    );
    expect(httpRes.status).toBe(200);
    const httpBody = (await httpRes.json()) as {
      count: number;
      results: Array<{ id: string }>;
    };
    expect(httpBody.count).toBe(1);
    expect(httpBody.results[0]?.id).toBe(noteEn.id);

    const mcpRes = await app.request("/api/public/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "MCP-Protocol-Version": "2025-06-18",
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "jant_public_posts_search",
          arguments: { q: "Notebook", collection: "craft" },
        },
      }),
    });
    expect(mcpRes.status).toBe(200);
    const mcpBody = (await mcpRes.json()) as {
      result: {
        structuredContent: { count: number; results: Array<{ id: string }> };
      };
    };
    expect(mcpBody.result.structuredContent.count).toBe(1);
    expect(mcpBody.result.structuredContent.results[0]?.id).toBe(quoteZh.id);
  });
});
