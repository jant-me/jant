import { describe, expect, it } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import { DEFAULT_TEST_SITE_ID } from "../../../__tests__/helpers/db.js";
import {
  buildWanderShareQrTarget,
  WANDER_SHARE_QR_MAX_CHARS,
} from "../../../lib/wander-share-card.js";
import { partialPageRoutes } from "../partials.js";
import { wanderRoutes } from "../wander.js";

const DAY_SECONDS = 24 * 60 * 60;

async function createWanderShareTestApp(
  options: {
    authenticated?: boolean;
    wanderAccess?: "off" | "author" | "everyone";
    providerConfigured?: boolean;
  } = {},
) {
  const testApp = createTestApp({
    authenticated: options.authenticated ?? false,
    env:
      (options.providerConfigured ?? true)
        ? { EMBEDDING_BASE_URL: "https://embeddings.example.com/v1" }
        : undefined,
  });
  await testApp.services.settings.set(
    "WANDER_ACCESS",
    options.wanderAccess ?? "everyone",
  );
  testApp.app.route("/", partialPageRoutes);
  testApp.app.route("/wander", wanderRoutes);
  return testApp;
}

describe("buildWanderShareQrTarget", () => {
  it("encodes the full ?trail= URL when within the clean QR character budget", () => {
    const ids = [
      "pst_01h455vb4pex5vsknk084sn02a",
      "pst_01h455vb4pex5vsknk084sn02b",
      "pst_01h455vb4pex5vsknk084sn02c",
    ];
    const target = buildWanderShareQrTarget({
      siteOrigin: "https://example.com",
      sitePathPrefix: "",
      threadIds: ids,
    });

    expect(target.usedFallback).toBe(false);
    expect(target.permalink).toBe(
      `https://example.com/wander?trail=${ids.join(",")}`,
    );
    expect(target.siteAddress).toBe("example.com/wander");
  });

  it("falls back to ?from=<first> when the trail URL exceeds the QR budget", () => {
    const ids = Array.from(
      { length: 10 },
      (_, idx) => `pst_01h455vb4pex5vsknk084sn0${String(idx).padStart(2, "0")}`,
    );
    const fullLength = `https://example.com/wander?trail=${ids.join(",")}`
      .length;
    expect(fullLength).toBeGreaterThan(WANDER_SHARE_QR_MAX_CHARS);

    const target = buildWanderShareQrTarget({
      siteOrigin: "https://example.com",
      sitePathPrefix: "",
      threadIds: ids,
    });

    expect(target.usedFallback).toBe(true);
    expect(target.permalink).toBe(`https://example.com/wander?from=${ids[0]}`);
    expect(target.siteAddress).toBe("example.com/wander");
  });

  it("respects sitePathPrefix and secondary language prefix", () => {
    const ids = [
      "pst_01h455vb4pex5vsknk084sn02a",
      "pst_01h455vb4pex5vsknk084sn02b",
    ];
    const target = buildWanderShareQrTarget({
      siteOrigin: "https://example.com",
      sitePathPrefix: "/blog",
      langPrefix: "zh-hans",
      threadIds: ids,
    });

    expect(target.permalink).toBe(
      `https://example.com/blog/zh-hans/wander?trail=${ids.join(",")}`,
    );
    expect(target.siteAddress).toBe("example.com/blog/zh-hans/wander");
  });

  it("ignores unsafe langPrefix values that could resolve to another host", () => {
    const ids = ["pst_01h455vb4pex5vsknk084sn02a"];
    const target = buildWanderShareQrTarget({
      siteOrigin: "https://example.com",
      sitePathPrefix: "",
      langPrefix: "/evil.com",
      threadIds: ids,
    });

    expect(target.permalink).toBe(`https://example.com/wander?trail=${ids[0]}`);
    expect(target.siteAddress).toBe("example.com/wander");
  });
});

describe("POST /_/share-wander", () => {
  it("renders a multi-stop Wander share card with time gaps, itinerary header, and no alt branch clutter", async () => {
    const { app, services } = await createWanderShareTestApp();
    const baseTs = Date.UTC(2024, 3, 10, 12, 0, 0) / 1000;

    const first = await services.posts.create({
      format: "note",
      title: "First stop",
      bodyMarkdown: "Opening note about slow reading.",
      status: "published",
      publishedAt: baseTs,
    });
    const second = await services.posts.create({
      format: "quote",
      quoteText: "Good tools stay quiet.",
      title: "Ada",
      status: "published",
      publishedAt: baseTs + 400 * DAY_SECONDS,
    });
    const third = await services.posts.create({
      format: "link",
      title: "The Slow Web",
      url: "https://jackcheng.com/the-slow-web/",
      bodyMarkdown: "Still holds up.",
      status: "published",
      publishedAt: baseTs + 150 * DAY_SECONDS,
    });

    const res = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadIds: [first.threadId, second.threadId, third.threadId],
      }),
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("data-share-card");
    expect(html).toContain("data-share-card-uncut");
    expect(html).toContain("3 stops");
    expect(html).toContain("1 year later");
    expect(html).toContain("8 months earlier");
    expect(html).toContain("First stop");
    expect(html).toContain("Good tools stay quiet.");
    expect(html).toContain("The Slow Web");
    expect(html).toContain("jackcheng.com");
    // Each stop renders as its own mounted paper sheet on the mat
    expect(
      html.match(/class="share-card-paper share-wander-card"/g),
    ).toHaveLength(3);
    // Inline icon SVG rendered for link domain and QR code
    expect(html).toContain("<svg");
    // No interactive connector controls on the share card
    expect(html).not.toContain("wander-connector-repick");
  });

  it("filters out drafts and Private posts even for an authenticated author", async () => {
    const { app, services } = await createWanderShareTestApp({
      authenticated: true,
    });
    const pub = await services.posts.create({
      format: "note",
      bodyMarkdown: "Public thought",
      status: "published",
    });
    const priv = await services.posts.create({
      format: "note",
      bodyMarkdown: "Secret private thought",
      status: "published",
      visibility: "private",
    });
    const draft = await services.posts.create({
      format: "note",
      bodyMarkdown: "Unpublished draft thought",
      status: "draft",
    });

    const res = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        threadIds: [pub.threadId, priv.threadId, draft.threadId],
      }),
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Public thought");
    expect(html).not.toContain("Secret private thought");
    expect(html).not.toContain("Unpublished draft thought");
    expect(html).toContain("1 stop");
  });

  it("returns 404 when Wander is off or no shareable posts exist", async () => {
    const { app, services } = await createWanderShareTestApp({
      wanderAccess: "off",
    });
    const pub = await services.posts.create({
      format: "note",
      bodyMarkdown: "Hello",
      status: "published",
    });

    const disabledRes = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadIds: [pub.threadId] }),
    });
    expect(disabledRes.status).toBe(404);
  });

  it("returns 400 on malformed request bodies", async () => {
    const { app } = await createWanderShareTestApp();

    const badJson = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{",
    });
    expect(badJson.status).toBe(400);

    const emptyIds = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadIds: [] }),
    });
    expect(emptyIds.status).toBe(400);
  });

  it("ignores unconfigured or malicious lang values on multilingual sites", async () => {
    const { app, services } = await createWanderShareTestApp();
    await services.settings.set("SITE_LANGUAGE", "en");
    await services.settings.set("MULTILINGUAL_ENABLED", "true");
    await services.settings.set("ADDITIONAL_LANGUAGES", "zh-Hans");
    const post = await services.posts.create({
      format: "note",
      bodyMarkdown: "Multilingual stop",
      status: "published",
    });

    for (const badLang of ["/evil.com", "/[bad", "fr"]) {
      const res = await app.request("/_/share-wander", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ threadIds: [post.threadId], lang: badLang }),
      });
      expect(res.status).toBe(200);
      const html = await res.text();
      expect(html).not.toContain("evil.com");
      expect(html).not.toContain("/fr/wander");
    }

    const validRes = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadIds: [post.threadId], lang: "zh-hans" }),
    });
    expect(validRes.status).toBe(200);
    expect(await validRes.text()).toContain("/zh-hans/wander");
  });

  it("includes compact images on stops from same-origin paths", async () => {
    const { app, services } = await createWanderShareTestApp();
    const post = await services.posts.create({
      format: "note",
      bodyMarkdown: "Post with photos",
      status: "published",
    });
    for (let i = 0; i < 4; i += 1) {
      await services.media.create({
        postId: post.id,
        filename: `wander-${i}.jpg`,
        originalName: `wander-${i}.jpg`,
        mimeType: "image/jpeg",
        size: 1024,
        storageKey: `media/${DEFAULT_TEST_SITE_ID}/wander-${i}.jpg`,
        width: 800,
        height: 600,
      });
    }

    const res = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadIds: [post.threadId] }),
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-count="3"');
    expect(html).toContain("+1");
  });

  it("renders both root context and latest reply when a Wander stop is a Thread", async () => {
    const { app, services } = await createWanderShareTestApp();
    const baseTs = Date.UTC(2023, 0, 16, 12, 0, 0) / 1000;

    const root = await services.posts.create({
      format: "quote",
      quoteText: "One in five men say they have no close friends.",
      title: "The Times",
      status: "published",
      publishedAt: baseTs,
    });
    const middle = await services.posts.create({
      format: "note",
      bodyMarkdown: "Still thinking about this a year later.",
      status: "published",
      replyToId: root.id,
      publishedAt: baseTs + 365 * DAY_SECONDS,
    });
    const latest = await services.posts.create({
      format: "note",
      bodyMarkdown: "Two years later, I finally have close friends.",
      status: "published",
      replyToId: middle.id,
      publishedAt: baseTs + 730 * DAY_SECONDS,
    });
    // A trailing draft reply must never leak into the share image
    await services.posts.create({
      format: "note",
      bodyMarkdown: "Secret draft follow-up",
      status: "draft",
      replyToId: latest.id,
    });

    const res = await app.request("/_/share-wander", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ threadIds: [root.threadId] }),
    });

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("data-thread");
    expect(html).toContain("One in five men say they have no close friends.");
    expect(html).toContain("The Times");
    expect(html).toContain('data-hidden="1"');
    expect(html).toContain("Two years later, I finally have close friends.");
    expect(html).toContain("3 / 3");
    expect(html).not.toContain("Secret draft follow-up");
  });
});

describe("GET /wander?trail=...", () => {
  it("restores all walked stops in order and reveals the Share button immediately", async () => {
    const { app, services } = await createWanderShareTestApp();
    const baseTs = Date.UTC(2024, 0, 15, 12, 0, 0) / 1000;

    const first = await services.posts.create({
      format: "note",
      bodyMarkdown: "Trail stop one",
      status: "published",
      publishedAt: baseTs,
    });
    const second = await services.posts.create({
      format: "note",
      bodyMarkdown: "Trail stop two",
      status: "published",
      publishedAt: baseTs + 60 * DAY_SECONDS,
    });

    const res = await app.request(
      `/wander?trail=${first.threadId},${second.threadId}`,
    );

    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("Trail stop one");
    expect(html).toContain("Trail stop two");
    expect(html).toContain("2 months later");
    expect(html).toContain("data-wander-share");
    expect(html).not.toMatch(/data-wander-share-bar[^>]*hidden/);
  });
});
