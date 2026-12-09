/**
 * Wander Service & Embedding Math Tests
 */

import { describe, expect, it } from "vitest";
import {
  cosineInt8,
  createEmbeddingProvider,
  decodeInt8FromBase64,
  quantizeInt8ToBase64,
  type EmbeddingProvider,
} from "../../lib/embedding.js";
import { shouldShowWanderNavItem } from "../../lib/wander-access.js";
import type { AppConfig } from "../../types.js";
import { createServices } from "../index.js";
import {
  createTestDatabase,
  DEFAULT_TEST_SITE_ID,
} from "../../__tests__/helpers/db.js";

/**
 * Deterministic toy embedding provider mapping topic keywords onto orthogonal
 * axes so semantic similarity tests are 100% repeatable without network calls.
 */
function createTopicEmbeddingProvider(): EmbeddingProvider & {
  calls: number;
} {
  const provider = {
    model: "test-embed-v1",
    kind: "openai-compatible" as const,
    calls: 0,
    async embed(texts: string[]): Promise<number[][]> {
      provider.calls += 1;
      return texts.map((raw) => {
        const t = raw.toLowerCase();
        // 4-axis topic space: [craft/software, travel/kyoto, cooking, privacy/diary]
        const v = [0.05, 0.05, 0.05, 0.05];
        if (
          t.includes("craft") ||
          t.includes("software") ||
          t.includes("slow") ||
          t.includes("minimal")
        ) {
          v[0] += 1.0;
        }
        if (
          t.includes("kyoto") ||
          t.includes("rain") ||
          t.includes("travel") ||
          t.includes("temple")
        ) {
          v[1] += 1.0;
        }
        if (t.includes("coffee") || t.includes("roast") || t.includes("brew")) {
          v[2] += 1.0;
        }
        if (t.includes("secret") || t.includes("private")) {
          v[0] += 0.9; // shares craft topic while being private
          v[3] += 0.3;
        }
        return v;
      });
    },
  };
  return provider;
}

describe("embedding vector quantization", () => {
  it("preserves cosine similarity after int8 base64 round-trip", () => {
    const a = [0.8, 0.2, -0.5, 0.1, 0.9, -0.3];
    const b = [0.75, 0.25, -0.45, 0.15, 0.85, -0.25];
    const c = [-0.8, -0.1, 0.6, 0.0, -0.7, 0.4];

    const qa = decodeInt8FromBase64(quantizeInt8ToBase64(a).base64);
    const qb = decodeInt8FromBase64(quantizeInt8ToBase64(b).base64);
    const qc = decodeInt8FromBase64(quantizeInt8ToBase64(c).base64);

    expect(cosineInt8(qa, qb)).toBeGreaterThan(0.98);
    expect(cosineInt8(qa, qc)).toBeLessThan(-0.9);
  });

  it("prefers explicit EMBEDDING_BASE_URL over implicit Workers AI binding", () => {
    const fakeAi = { run: async () => ({ data: [[0.1, 0.2]] }) };
    const httpFirst = createEmbeddingProvider({
      AI: fakeAi,
      EMBEDDING_BASE_URL: "https://example.test/v1",
      EMBEDDING_MODEL: "mongodb/voyage-4",
    });
    expect(httpFirst?.kind).toBe("openai-compatible");
    expect(httpFirst?.model).toBe("mongodb/voyage-4");

    const workersFallback = createEmbeddingProvider({ AI: fakeAi });
    expect(workersFallback?.kind).toBe("workers-ai");
    expect(workersFallback?.model).toBe("@cf/baai/bge-m3");
  });
});

describe("shouldShowWanderNavItem", () => {
  function mockWanderConfig(
    overrides: Partial<AppConfig["wander"]>,
  ): AppConfig {
    return {
      wander: {
        providerConfigured: true,
        providerLabel: "mongodb/voyage-4",
        access: "everyone",
        storedAccess: "",
        showRelated: true,
        readyCount: 0,
        publicReadyCount: 0,
        lastIndexError: "",
        ...overrides,
      },
    } as AppConfig;
  }

  it("hides Wander on brand-new sites for both readers and authors", () => {
    const empty = mockWanderConfig({ readyCount: 0, publicReadyCount: 0 });
    expect(shouldShowWanderNavItem(empty, false)).toBe(false);
    expect(shouldShowWanderNavItem(empty, true)).toBe(false);

    const earlyAuthor = mockWanderConfig({
      readyCount: 3,
      publicReadyCount: 3,
    });
    expect(shouldShowWanderNavItem(earlyAuthor, true)).toBe(true);
    expect(shouldShowWanderNavItem(earlyAuthor, false)).toBe(false);

    const mature = mockWanderConfig({ readyCount: 10, publicReadyCount: 10 });
    expect(shouldShowWanderNavItem(mature, false)).toBe(true);
  });
});

describe("WanderService", () => {
  it("indexes threads, isolates public vs author neighbors, and supports paired wander + jump", async () => {
    const { db, rawQuery } = await createTestDatabase();
    const services = createServices(db, rawQuery, DEFAULT_TEST_SITE_ID);
    const provider = createTopicEmbeddingProvider();

    const oldTs = 1700000000;
    const pCraft1 = await services.posts.create({
      format: "note",
      title: "Calm software craft",
      bodyMarkdown: "Why slow and minimal software ages better.",
      visibility: "public",
      publishedAt: oldTs,
    });
    const pCraft2 = await services.posts.create({
      format: "quote",
      quoteText: "Minimal craft is about removing the unnecessary.",
      visibility: "public",
      publishedAt: oldTs + 400 * 86400,
    });
    const pPrivateCraft = await services.posts.create({
      format: "note",
      title: "Secret craft thoughts",
      bodyMarkdown: "Private reflection on minimal software craft.",
      visibility: "private",
      publishedAt: oldTs + 100 * 86400,
    });
    const pTravel1 = await services.posts.create({
      format: "note",
      title: "Rain in Kyoto",
      bodyMarkdown: "Walking quietly past a temple during autumn travel.",
      visibility: "public",
      publishedAt: oldTs + 200 * 86400,
    });
    const pTravel2 = await services.posts.create({
      format: "note",
      title: "Kyoto morning train",
      bodyMarkdown: "More travel notes from a quiet temple street in Kyoto.",
      visibility: "public",
      publishedAt: oldTs + 500 * 86400,
    });

    const batch = await services.wander.indexBatch(provider, { limit: 20 });
    expect(batch.indexed).toBe(5);
    expect(batch.remaining).toBe(0);
    expect(batch.neighborsRebuilt).toBe(true);
    expect(batch.status.publicIndexedThreads).toBe(4);

    // Second run is a no-op thanks to content_hash caching.
    const callsBefore = provider.calls;
    const secondRun = await services.wander.indexBatch(provider, { limit: 20 });
    expect(secondRun.processed).toBe(0);
    expect(provider.calls).toBe(callsBefore);

    // Public related posts for pCraft1 must include pCraft2 and NEVER pPrivateCraft.
    const publicRelated = await services.wander.getRelatedThreads({
      threadId: pCraft1.threadId,
      asAuthor: false,
      multilingualEnabled: false,
      limit: 3,
    });
    expect(publicRelated.map((r) => r.threadId)).toContain(pCraft2.threadId);
    expect(publicRelated.map((r) => r.threadId)).not.toContain(
      pPrivateCraft.threadId,
    );

    // Author related posts include private craft post with isPrivate = true.
    const authorRelated = await services.wander.getRelatedThreads({
      threadId: pCraft1.threadId,
      asAuthor: true,
      multilingualEnabled: false,
      limit: 3,
    });
    const privEntry = authorRelated.find(
      (r) => r.threadId === pPrivateCraft.threadId,
    );
    expect(privEntry?.isPrivate).toBe(true);

    // Initial walk starting from pCraft1 chains pCraft2 (not private).
    const walk = await services.wander.getInitialWalk({
      fromThreadId: pCraft1.threadId,
      asAuthor: false,
      multilingualEnabled: false,
      count: 3,
    });
    expect(walk?.stops[0]?.threadId).toBe(pCraft1.threadId);
    expect(walk?.stops[0]?.gapSeconds).toBeNull();
    expect(walk?.stops.map((s) => s.threadId)).toContain(pCraft2.threadId);
    expect(walk?.stops.map((s) => s.threadId)).not.toContain(
      pPrivateCraft.threadId,
    );

    // Continuing a walk from pCraft2 returns additional unseen stops.
    const more = await services.wander.continueWalk({
      fromThreadId: pCraft2.threadId,
      excludeThreadIds: [pCraft1.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      count: 2,
    });
    expect(more.stops.map((s) => s.threadId)).not.toContain(pCraft1.threadId);
    expect(more.stops.map((s) => s.threadId)).not.toContain(pCraft2.threadId);

    // Pivoting from pCraft2 while excluding pCraft1 never repeats pCraft1.
    const pivoted = await services.wander.getInitialWalk({
      fromThreadId: pCraft2.threadId,
      excludeThreadIds: [pCraft1.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      count: 4,
    });
    expect(pivoted?.stops[0]?.threadId).toBe(pCraft2.threadId);
    expect(pivoted?.stops.map((s) => s.threadId)).not.toContain(
      pCraft1.threadId,
    );

    // Shuffle away from pCraft1 lands in the travel island instead of craft.
    const shuffled = await services.wander.getShuffleWalk({
      awayFromThreadId: pCraft1.threadId,
      excludeThreadIds: [pCraft1.threadId, pCraft2.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      count: 3,
    });
    expect(shuffled).not.toBeNull();
    expect([pTravel1.threadId, pTravel2.threadId]).toContain(
      shuffled!.stops[0]!.threadId,
    );

    // Interactive fork walk: initial stop + 2 distinct public forks (private excluded).
    const forkStart = await services.wander.getInitialStopWithForks({
      fromThreadId: pCraft1.threadId,
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(forkStart?.stop.threadId).toBe(pCraft1.threadId);
    expect(forkStart?.stop.gapSeconds).toBeNull();
    expect(forkStart?.forks.length).toBe(2);
    expect(new Set(forkStart!.forks.map((f) => f.threadId)).size).toBe(2);
    expect(forkStart!.forks.map((f) => f.threadId)).not.toContain(
      pCraft1.threadId,
    );
    expect(forkStart!.forks.map((f) => f.threadId)).not.toContain(
      pPrivateCraft.threadId,
    );

    // Stepping into a chosen fork computes gapSeconds and excludes visited stops.
    const chosenId = forkStart!.forks[0]!.threadId;
    const forkStep = await services.wander.getNextStopWithForks({
      fromThreadId: pCraft1.threadId,
      toThreadId: chosenId,
      excludeThreadIds: [pCraft1.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(forkStep?.stop.threadId).toBe(chosenId);
    expect(typeof forkStep?.stop.gapSeconds).toBe("number");
    expect(forkStep!.forks.map((f) => f.threadId)).not.toContain(
      pCraft1.threadId,
    );
    expect(forkStep!.forks.map((f) => f.threadId)).not.toContain(chosenId);

    // Stepping directly into a private post as a public reader is rejected.
    const forbiddenStep = await services.wander.getNextStopWithForks({
      fromThreadId: pCraft1.threadId,
      toThreadId: pPrivateCraft.threadId,
      excludeThreadIds: [pCraft1.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(forbiddenStep).toBeNull();

    // Passing a private `fromThreadId` as a public reader never leaks its timing or thread ID.
    const privateFromStep = await services.wander.getNextStopWithForks({
      fromThreadId: pPrivateCraft.threadId,
      toThreadId: pCraft1.threadId,
      excludeThreadIds: [],
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(privateFromStep?.stop.threadId).toBe(pCraft1.threadId);
    expect(privateFromStep?.stop.gapSeconds).toBeNull();

    // Refreshing forks for a stop excludes previously dealt fork IDs.
    const dealtIds = forkStart!.forks.map((f) => f.threadId);
    const refreshedForks = await services.wander.getForksForThread({
      fromThreadId: pCraft1.threadId,
      excludeThreadIds: dealtIds,
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(refreshedForks.length).toBeGreaterThan(0);
    for (const id of dealtIds) {
      expect(refreshedForks.map((f) => f.threadId)).not.toContain(id);
    }

    // Refreshing forks for a private post as a public reader returns nothing.
    const privateForks = await services.wander.getForksForThread({
      fromThreadId: pPrivateCraft.threadId,
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(privateForks).toEqual([]);

    // Shuffle with forks lands on an unseen island and pairs fresh forks.
    const shuffledForks = await services.wander.getShuffleStopWithForks({
      awayFromThreadId: pCraft1.threadId,
      excludeThreadIds: [pCraft1.threadId, pCraft2.threadId],
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });
    expect(shuffledForks).not.toBeNull();
    expect([pTravel1.threadId, pTravel2.threadId]).toContain(
      shuffledForks!.stop.threadId,
    );
    expect(shuffledForks!.forks.map((f) => f.threadId)).not.toContain(
      shuffledForks!.stop.threadId,
    );

    // Multi-batch rebuild (`rebuild: true` on batch 1, `rebuild: false` on subsequent
    // batches) must re-embed every thread and rebuild neighbors on the final batch.
    const rb1 = await services.wander.indexBatch(provider, {
      limit: 2,
      rebuild: true,
    });
    expect(rb1.indexed).toBe(2);
    expect(rb1.remaining).toBe(3);
    expect(rb1.neighborsRebuilt).toBe(false);

    const rb2 = await services.wander.indexBatch(provider, {
      limit: 2,
      rebuild: false,
    });
    expect(rb2.indexed).toBe(2);
    expect(rb2.remaining).toBe(1);
    expect(rb2.neighborsRebuilt).toBe(false);

    const rb3 = await services.wander.indexBatch(provider, {
      limit: 2,
      rebuild: false,
    });
    expect(rb3.indexed).toBe(1);
    expect(rb3.remaining).toBe(0);
    expect(rb3.neighborsRebuilt).toBe(true);

    // Flipping visibility from private -> public without editing text must
    // refresh public neighbors incrementally without re-calling the embedding API.
    const callsBeforeFlip = provider.calls;
    await services.posts.update(pPrivateCraft.id, { visibility: "public" });
    await services.wander.indexThread(provider, pPrivateCraft.threadId, {
      multilingualEnabled: false,
    });
    expect(provider.calls).toBe(callsBeforeFlip);

    const publicRelatedAfterFlip = await services.wander.getRelatedThreads({
      threadId: pCraft1.threadId,
      asAuthor: false,
      multilingualEnabled: false,
      limit: 3,
    });
    expect(publicRelatedAfterFlip.map((r) => r.threadId)).toContain(
      pPrivateCraft.threadId,
    );
  });

  it("anchors Slot 0 to the recent trail theme while letting Slot 1 turn a corner from the latest stop", async () => {
    const { db, rawQuery } = await createTestDatabase();
    const services = createServices(db, rawQuery, DEFAULT_TEST_SITE_ID);
    const provider = createTopicEmbeddingProvider();

    const nowSec = Math.floor(Date.now() / 1000);
    const year = 365 * 24 * 60 * 60;

    // Two earlier stops establishing a "craft/software" trail theme
    const craft1 = await services.posts.create({
      format: "note",
      title: "Craft foundations",
      bodyMarkdown: "Minimal software craft takes patience and quiet focus.",
      status: "published",
      publishedAt: nowSec - 3 * year,
    });
    const craft2 = await services.posts.create({
      format: "note",
      title: "Slow tools",
      bodyMarkdown: "Slow minimal software rewards long-term craft.",
      status: "published",
      publishedAt: nowSec - 2 * year,
    });

    // Latest stop is a bridge post touching both craft and kyoto/travel
    const bridge = await services.posts.create({
      format: "note",
      title: "Coding in Kyoto",
      bodyMarkdown:
        "Thinking about minimal software craft while walking through Kyoto rain.",
      status: "published",
      publishedAt: nowSec - 60 * 24 * 60 * 60,
    });

    // On-theme candidates continuing the craft trail
    const craftNext1 = await services.posts.create({
      format: "note",
      title: "Quiet craft",
      bodyMarkdown: "Minimal software built with care lasts for years.",
      status: "published",
      publishedAt: nowSec - 4 * year,
    });
    const craftNext2 = await services.posts.create({
      format: "note",
      title: "Enduring tools",
      bodyMarkdown: "Slow software craft over noisy churn.",
      status: "published",
      publishedAt: nowSec - 5 * year,
    });

    // Off-theme tangent candidates matching only the kyoto half of `bridge`
    const travel1 = await services.posts.create({
      format: "quote",
      title: "Kyoto notebook",
      quoteText: "Kyoto temple rain turns every travel afternoon quiet.",
      status: "published",
      publishedAt: nowSec - 1 * year,
    });
    const travel2 = await services.posts.create({
      format: "quote",
      title: "Rainy temple",
      quoteText: "Travel slowly through Kyoto temples in the rain.",
      status: "published",
      publishedAt: nowSec - 3 * year,
    });

    const batch = await services.wander.indexBatch(provider, { limit: 20 });
    expect(batch.indexed).toBe(7);

    // Run several draws to confirm Slot 0 consistently stays on the craft trail
    // while Slot 1 favors the contrasting travel tangent.
    const craftNextIds = new Set([craftNext1.threadId, craftNext2.threadId]);
    const travelIds = new Set([travel1.threadId, travel2.threadId]);

    let slot1TravelHits = 0;
    for (let i = 0; i < 10; i += 1) {
      const forks = await services.wander.getForksForThread({
        fromThreadId: bridge.threadId,
        recentTrailIds: [craft1.threadId, craft2.threadId],
        excludeThreadIds: [craft1.threadId, craft2.threadId],
        asAuthor: false,
        multilingualEnabled: false,
        forkCount: 2,
      });
      expect(forks).toHaveLength(2);
      expect(craftNextIds.has(forks[0]!.threadId)).toBe(true);
      if (travelIds.has(forks[1]!.threadId)) slot1TravelHits += 1;
    }
    expect(slot1TravelHits).toBeGreaterThanOrEqual(5);
  });

  it("expands to 2-hop semantic bridges when 1-hop neighbors are exhausted", async () => {
    const { db, rawQuery } = await createTestDatabase();
    const services = createServices(db, rawQuery, DEFAULT_TEST_SITE_ID);
    const provider = createTopicEmbeddingProvider();

    const nowSec = Math.floor(Date.now() / 1000);
    const day = 24 * 60 * 60;

    // 6 pure craft posts + 1 bridge (craft + kyoto, rank 7 in craftStart's Top-20)
    // + 16 unrelated coffee posts (fill ranks 8-20) + 1 pure kyoto post pushed
    // outside craftStart's Top-20, reachable via 2-hop through `bridge`.
    const craftPosts = [];
    for (let i = 0; i < 6; i += 1) {
      craftPosts.push(
        await services.posts.create({
          format: "note",
          title: `Craft note ${i}`,
          bodyMarkdown: `Minimal software craft essay number ${i} about slow tools.`,
          status: "published",
          publishedAt: nowSec - (i + 2) * 30 * day,
        }),
      );
    }
    const bridge = await services.posts.create({
      format: "note",
      title: "Craft and Kyoto",
      bodyMarkdown:
        "Minimal software craft notes written while walking through Kyoto rain.",
      status: "published",
      publishedAt: nowSec - 10 * day,
    });
    const coffeePosts = [];
    for (let i = 0; i < 16; i += 1) {
      coffeePosts.push(
        await services.posts.create({
          format: "note",
          title: `Coffee log ${i}`,
          bodyMarkdown: `Morning coffee roast brew notes number ${i}.`,
          status: "published",
          publishedAt: nowSec - (i + 3) * 15 * day,
        }),
      );
    }
    const kyotoFar = await services.posts.create({
      format: "note",
      title: "Pure Kyoto rain",
      bodyMarkdown: "Kyoto temple rain turns every travel afternoon quiet.",
      status: "published",
      publishedAt: nowSec - 400 * day,
    });

    const batch = await services.wander.indexBatch(provider, { limit: 30 });
    expect(batch.indexed).toBe(24);

    const craftStart = craftPosts[0]!;
    // Exclude every other craft post, the bridge, and all coffee posts so
    // `craftStart`'s 1-hop Top-20 has 0 eligible candidates left.
    const excludeAllDirect = [
      ...craftPosts.slice(1).map((p) => p.threadId),
      bridge.threadId,
      ...coffeePosts.map((p) => p.threadId),
    ];

    const expanded = await services.wander.getForksForThread({
      fromThreadId: craftStart.threadId,
      excludeThreadIds: excludeAllDirect,
      asAuthor: false,
      multilingualEnabled: false,
      forkCount: 2,
    });

    expect(expanded.map((f) => f.threadId)).toContain(kyotoFar.threadId);
  });
});
