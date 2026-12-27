/**
 * A path outside ASCII is an address like any other.
 *
 * A site that moves to Jant keeps its old addresses, and many are written in
 * Chinese or another script. Browsers send them percent-encoded, headers can
 * carry nothing else, and the registry stores them readable, so every page
 * and redirect here crosses between the two forms. These go through the real
 * `createApp()`: an address left readable in a `Link` or `Location` header
 * fails only once a real `Headers` object gets it.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../app.js";
import type { Database } from "../db/index.js";
import { createServices, type Services } from "../services/index.js";
import type { Bindings } from "../types.js";
import { createTestDatabase, DEFAULT_TEST_SITE_ID } from "./helpers/db.js";

const ORIGIN = "https://blog.example";
const POST_PATH = "/posts/%E4%BD%A0%E5%A5%BD%EF%BC%8C%E4%B8%96%E7%95%8C";
const COLLECTION_PATH = "/%E9%98%85%E8%AF%BB";

const executionCtx = {
  waitUntil() {},
  passThroughOnException() {},
  props: {},
} as unknown as Parameters<ReturnType<typeof createApp>["fetch"]>[2];

describe("paths outside ASCII", () => {
  let services: Services;
  let slug: string;
  let get: (
    path: string,
    headers?: Record<string, string>,
  ) => Promise<Response>;

  beforeAll(async () => {
    const { db, sqlite } = createTestDatabase();
    services = createServices(
      db as unknown as Database,
      { query: async () => [] } as unknown as Parameters<
        typeof createServices
      >[1],
      DEFAULT_TEST_SITE_ID,
      { slugIdLength: 5 },
    );
    await services.settings.completeOnboarding();

    const reading = await services.collections.create({
      slug: "reading",
      title: "Reading",
    });
    const post = await services.posts.create({
      format: "note",
      title: "你好，世界",
      bodyMarkdown: "正文",
      status: "published",
      publishedAt: 1_760_000_000,
      collectionIds: [reading.id],
    });
    slug = post.slug;
    await services.customUrls.create({
      path: "/posts/你好，世界",
      targetType: "post",
      targetId: post.id,
    });
    await services.customUrls.create({
      path: "/阅读",
      targetType: "collection",
      targetId: reading.id,
    });
    await services.customUrls.create({
      path: "/旧文章",
      targetType: "redirect",
      toPath: "/posts/你好，世界",
    });
    await services.customUrls.create({
      path: "/café",
      targetType: "redirect",
      toPath: "/crème?tab=brûlée",
    });
    await services.navItems.create({
      type: "link",
      label: "阅读",
      url: "/阅读",
    });

    const app = createApp();
    get = async (path, headers) =>
      app.fetch(
        new Request(`${ORIGIN}${path}`, { redirect: "manual", headers }),
        {
          SITE_ORIGIN: ORIGIN,
          AUTH_SECRET: "x".repeat(40),
          NODE_SQLITE: sqlite,
        } as unknown as Bindings,
        executionCtx,
      );
  });

  it("serves a post there, and names it percent-encoded", async () => {
    const res = await get(POST_PATH);

    expect(res.status).toBe(200);
    expect(res.headers.get("link")).toContain(`<${POST_PATH}.md>`);
    const html = await res.text();
    expect(html).toContain(
      `<link rel="canonical" href="${ORIGIN}${POST_PATH}"`,
    );
  });

  // WordPress writes its escapes in lowercase, so links to a moved site do.
  it("reads lowercase escapes", async () => {
    expect((await get(POST_PATH.toLowerCase())).status).toBe(200);
  });

  it("serves the post's Markdown by suffix and by Accept", async () => {
    expect((await get(`${POST_PATH}.md`)).status).toBe(200);
    const res = await get(POST_PATH, { accept: "text/markdown" });
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(`${ORIGIN}${POST_PATH}`);
  });

  it("redirects the slug there and leaves the query string as it was", async () => {
    const res = await get(`/${slug}?q=%E4%BD%A0%20a`);

    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(`${POST_PATH}?q=%E4%BD%A0%20a`);
  });

  it("serves a collection and its feed there, and marks its nav link", async () => {
    const res = await get(COLLECTION_PATH);
    expect(res.status).toBe(200);
    expect(await res.text()).toMatch(
      new RegExp(
        `<a[^>]*href="${COLLECTION_PATH}"[^>]*site-header-link-active|<a[^>]*site-header-link-active[^>]*href="${COLLECTION_PATH}"`,
      ),
    );

    const feed = await get(`${COLLECTION_PATH}/feed`);
    expect(feed.status).toBe(200);
    expect(await feed.text()).toContain(
      `<id>${ORIGIN}${COLLECTION_PATH}/feed</id>`,
    );
    expect((await get("/reading")).headers.get("location")).toBe(
      COLLECTION_PATH,
    );
  });

  it("redirects from one to another", async () => {
    const res = await get(`/${encodeURIComponent("旧文章")}`);
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe(POST_PATH);
  });

  // `é` fits in a header byte, so a readable one is sent as Latin-1 without
  // an error, and the browser reads it as something else.
  it("encodes accented letters in a redirect, however they were composed", async () => {
    const target = "/cr%C3%A8me?tab=br%C3%BBl%C3%A9e";
    for (const form of ["NFC", "NFD"]) {
      const res = await get(`/${encodeURIComponent("café".normalize(form))}`);
      expect(res.status, form).toBe(301);
      expect(res.headers.get("location"), form).toBe(target);
    }
  });

  it("names the post the same way in its feed entry and the sitemap", async () => {
    const feed = await (await get("/latest/feed")).text();
    expect(feed).toContain(`<id>${ORIGIN}${POST_PATH}</id>`);

    const sitemap = await (await get("/sitemap-posts-1.xml")).text();
    expect(sitemap).toContain(`<loc>${ORIGIN}${POST_PATH}</loc>`);
  });

  it("answers 404 for one nothing is stored at", async () => {
    expect((await get(`/${encodeURIComponent("没有")}`)).status).toBe(404);
    // Bytes that are not UTF-8: a GBK address from an old site.
    expect((await get("/%C4%E3")).status).toBe(404);
  });
});
