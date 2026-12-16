/**
 * Publishing stats through the real post service: posts counted by local
 * day, format, month, and year; words as the post stores them; and older
 * rows without a stored count counted once and written back.
 */

import { beforeEach, describe, expect, it } from "vitest";
import { eq, sql } from "drizzle-orm";
import {
  createTestDatabase,
  DEFAULT_TEST_SITE_ID,
} from "../../__tests__/helpers/db.js";
import type { Database } from "../../db/index.js";
import { posts as postTable } from "../../db/schema.js";
import { createPostService } from "../post.js";
import { createPublishingService } from "../publishing.js";

const SITE = DEFAULT_TEST_SITE_ID;

describe("PublishingService", () => {
  let db: Database;
  let posts: ReturnType<typeof createPostService>;
  let publishing: ReturnType<typeof createPublishingService>;

  beforeEach(() => {
    const testDb = createTestDatabase();
    db = testDb.db as unknown as Database;
    posts = createPostService(db, { slugIdLength: 5 }, SITE);
    publishing = createPublishingService(db, SITE);
  });

  describe("getReport", () => {
    // 2026-01-05 00:00 UTC is 08:00 in Shanghai.
    const at = Date.parse("2026-01-05T00:00:00Z") / 1000;
    const timeZone = "Asia/Shanghai";

    beforeEach(async () => {
      // 2026-01-01 00:00 in Shanghai, still 2025 in UTC.
      await posts.create({
        format: "note",
        title: "新年",
        bodyMarkdown: "Hello 世界 [read](https://example.org)",
        publishedAt: Date.parse("2025-12-31T16:00:00Z") / 1000,
        visibility: "private",
        status: "published",
      });
      await posts.create({
        format: "note",
        bodyMarkdown: "Last year",
        publishedAt: Date.parse("2025-12-31T15:59:59Z") / 1000,
        status: "published",
      });
      await posts.create({
        format: "quote",
        title: "Laozi",
        quoteText: "上善若水",
        url: "https://example.org/laozi",
        bodyMarkdown: "one",
        publishedAt: at,
        status: "published",
      });
      await posts.create({
        format: "link",
        title: "A link",
        url: "https://example.org",
        publishedAt: at,
        status: "published",
      });
      await posts.create({
        format: "note",
        bodyMarkdown: "Draft",
        status: "draft",
      });
      await posts.create({
        format: "note",
        bodyMarkdown: "Scheduled",
        publishedAt: at + 1,
        status: "published",
      });
    });

    it("counts one year by local day, format, and month", async () => {
      const report = await publishing.getReport({ at, timeZone });
      expect(report).toMatchObject({
        year: 2026,
        firstYear: 2025,
        currentYear: 2026,
        // 新年 + Hello 世界 read = 6; 上善若水 + one = 5; A link = 2.
        posts: 3,
        words: 13,
        activeDays: 2,
        formats: {
          titled: { posts: 1, words: 6 },
          untitled: { posts: 0, words: 0 },
          link: { posts: 1, words: 2 },
          quote: { posts: 1, words: 5 },
        },
        months: [{ month: "2026-01", posts: 3, words: 13 }],
        years: [
          { year: 2025, posts: 1, words: 2 },
          { year: 2026, posts: 3, words: 13 },
        ],
      });
      expect(report.days.map((day) => day.date)).toEqual([
        "2026-01-01",
        "2026-01-02",
        "2026-01-03",
        "2026-01-04",
        "2026-01-05",
      ]);
      expect(report.days[0]).toEqual({
        date: "2026-01-01",
        posts: 1,
        words: 6,
      });
      expect(report.days[4]).toEqual({
        date: "2026-01-05",
        posts: 2,
        words: 7,
      });
    });

    it("reports a past year in full", async () => {
      const report = await publishing.getReport({ at, timeZone, year: 2025 });
      expect(report).toMatchObject({
        year: 2025,
        posts: 1,
        words: 2,
        activeDays: 1,
        formats: { untitled: { posts: 1, words: 2 } },
      });
      expect(report.days).toHaveLength(365);
      expect(report.months).toHaveLength(12);
      expect(report.months[11]).toEqual({
        month: "2025-12",
        posts: 1,
        words: 2,
      });
    });

    it("clamps the year to the archive", async () => {
      expect(
        (await publishing.getReport({ at, timeZone, year: 1999 })).year,
      ).toBe(2025);
      expect(
        (await publishing.getReport({ at, timeZone, year: 2030 })).year,
      ).toBe(2026);
    });

    it("sums all years when year is 'all'", async () => {
      const report = await publishing.getReport({ at, timeZone, year: "all" });
      expect(report).toMatchObject({
        year: null,
        firstYear: 2025,
        currentYear: 2026,
        posts: 4,
        words: 15,
        activeDays: 3,
        formats: {
          titled: { posts: 1, words: 6 },
          untitled: { posts: 1, words: 2 },
          link: { posts: 1, words: 2 },
          quote: { posts: 1, words: 5 },
        },
        months: [],
        years: [
          { year: 2025, posts: 1, words: 2 },
          { year: 2026, posts: 3, words: 13 },
        ],
      });
      expect(report.days).toEqual([
        { date: "2025-12-31", posts: 1, words: 2 },
        { date: "2026-01-01", posts: 1, words: 6 },
        { date: "2026-01-05", posts: 2, words: 7 },
      ]);
    });
  });

  it("reports the current year when nothing is published", async () => {
    const at = Date.UTC(2026, 2, 1) / 1000;
    const report = await publishing.getReport({ at, timeZone: "UTC" });
    expect(report).toMatchObject({
      year: 2026,
      firstYear: 2026,
      posts: 0,
      words: 0,
      activeDays: 0,
      years: [{ year: 2026, posts: 0, words: 0 }],
    });
    expect(report.months.map((month) => month.month)).toEqual([
      "2026-01",
      "2026-02",
      "2026-03",
    ]);
  });

  describe("stored word counts", () => {
    async function storedCount(id: string): Promise<number | null> {
      const [row] = await db
        .select({ words: postTable.wordCount })
        .from(postTable)
        .where(eq(postTable.id, id));
      return row?.words ?? null;
    }

    it("stores a count when a post is created and updated", async () => {
      const post = await posts.create({
        format: "quote",
        quoteText: "上善若水",
        title: "Laozi",
        status: "published",
      });
      expect(await storedCount(post.id)).toBe(4);
      await posts.update(post.id, { bodyMarkdown: "Two words" });
      expect(await storedCount(post.id)).toBe(6);
      await posts.update(post.id, { quoteText: "水" });
      expect(await storedCount(post.id)).toBe(3);
    });

    it("counts rows stored without a count once and keeps the count", async () => {
      const at = Date.UTC(2026, 2, 1) / 1000;
      const post = await posts.create({
        format: "note",
        title: "Old",
        bodyMarkdown: "post from before counts were stored",
        publishedAt: at - 60,
        status: "published",
      });
      await db.run(
        sql`UPDATE post SET word_count = NULL WHERE id = ${post.id}`,
      );
      const report = await publishing.getReport({ at, timeZone: "UTC" });
      expect(report).toMatchObject({ posts: 1, words: 7 });
      expect(await storedCount(post.id)).toBe(7);
    });

    it("does not overwrite a word_count written by a concurrent edit during backfill", async () => {
      const at = Date.UTC(2026, 2, 1) / 1000;
      const post = await posts.create({
        format: "note",
        title: "Old",
        bodyMarkdown: "stale body",
        publishedAt: at - 60,
        status: "published",
      });
      await db.run(
        sql`UPDATE post SET word_count = NULL WHERE id = ${post.id}`,
      );

      // Simulate a concurrent edit landing after countUncounted reads the old
      // body and right before it executes its UPDATE batch.
      const originalBatch = db.batch.bind(db);
      let intercepted = false;
      const racedDb = new Proxy(db, {
        get(target, prop, receiver) {
          if (prop === "batch") {
            return async (queries: Parameters<Database["batch"]>[0]) => {
              if (!intercepted) {
                intercepted = true;
                await posts.update(post.id, {
                  bodyMarkdown: "freshly edited body with seven total words",
                });
              }
              return originalBatch(queries);
            };
          }
          return Reflect.get(target, prop, receiver);
        },
      });
      const racedPublishing = createPublishingService(racedDb, SITE);

      await racedPublishing.getReport({ at, timeZone: "UTC" });
      expect(intercepted).toBe(true);
      // "Old" (1) + "freshly edited body with seven total words" (7) = 8,
      // not the stale pre-edit count (3).
      expect(await storedCount(post.id)).toBe(8);
    });
  });
});
