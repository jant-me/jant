import { describe, expect, it } from "vitest";
import type { PublishingReport } from "../../services/publishing.js";
import {
  buildPublishingShareCard,
  formatCompactCount,
  formatSharePercent,
  summarizeWritingRhythm,
} from "../publishing-share-card.js";

function sampleHours(entries: Record<number, number> = {}): number[] {
  const hours = Array.from({ length: 24 }, () => 0);
  for (const [hour, count] of Object.entries(entries)) {
    hours[Number(hour)] = count;
  }
  return hours;
}

function sampleReport(
  overrides: Partial<PublishingReport> = {},
): PublishingReport {
  return {
    year: 2025,
    firstYear: 2024,
    currentYear: 2026,
    today: "2026-03-04",
    posts: 12,
    words: 4321,
    activeDays: 9,
    formats: {
      titled: { posts: 3, words: 3000 },
      untitled: { posts: 5, words: 900 },
      link: { posts: 2, words: 221 },
      quote: { posts: 2, words: 200 },
    },
    months: [
      { month: "2025-01", posts: 4, words: 800 },
      { month: "2025-07", posts: 4, words: 1200 },
    ],
    years: [],
    days: [
      { date: "2025-01-01", posts: 2, words: 120 },
      { date: "2025-01-02", posts: 1, words: 80 },
      { date: "2025-01-03", posts: 0, words: 0 },
      { date: "2025-07-04", posts: 2, words: 500 },
      { date: "2025-07-05", posts: 1, words: 100 },
      { date: "2025-07-06", posts: 1, words: 100 },
    ],
    hours: sampleHours({ 9: 3, 22: 5, 23: 4 }),
    topCollections: [
      { id: "col_1", title: "Reading", slug: "reading", posts: 4 },
    ],
    topDomains: [{ label: "github.com", posts: 2 }],
    topQuoteAuthors: [{ label: "Paul Graham", posts: 2 }],
    ...overrides,
  };
}

describe("buildPublishingShareCard", () => {
  it("assembles totals, highlights, formats, months, calendar, footer, and file name", () => {
    const card = buildPublishingShareCard(sampleReport(), {
      siteName: "Field Notes",
      siteAvatar: "avatars/site/face.webp",
      siteOrigin: "https://notes.example.com",
      sitePathPrefix: "/blog",
    });

    expect(card).toMatchObject({
      year: 2025,
      asOfDate: null,
      posts: 12,
      words: 4321,
      activeDays: 9,
      formats: {
        titled: { posts: 3, words: 3000 },
        untitled: { posts: 5, words: 900 },
        link: { posts: 2, words: 221 },
        quote: { posts: 2, words: 200 },
      },
      months: [
        { month: "2025-01", posts: 4, words: 800 },
        { month: "2025-07", posts: 4, words: 1200 },
      ],
      highlights: {
        longestStreakDays: 3,
        // Tied at 4 posts; July wins on words.
        busiestMonth: { month: "2025-07", posts: 4, words: 1200 },
        // Tied at 2 posts; Jul 4 wins on words.
        busiestDay: { date: "2025-07-04", posts: 2, words: 500 },
        avgWordsPerPost: 360,
      },
      siteName: "Field Notes",
      avatarUrl: "/blog/avatars/site/face.webp",
      siteAddress: "notes.example.com/blog",
      fileName: "publishing-stats-2025",
      rhythm: { window: "late_night", percent: 75, peakHour: 22, peakCount: 5 },
      topCollections: [
        { id: "col_1", title: "Reading", slug: "reading", posts: 4 },
      ],
      topDomains: [{ label: "github.com", posts: 2 }],
      topQuoteAuthors: [{ label: "Paul Graham", posts: 2 }],
    });
    expect(card.heatmap?.kind).toBe("year");
    const segments = card.heatmap?.kind === "year" ? card.heatmap.segments : [];
    expect(segments).toHaveLength(2);
    expect(segments[0]?.cells).toHaveLength(181);
    expect(segments[1]?.cells).toHaveLength(184);
    expect(card.qrSvg).toMatch(/^<svg[^>]*viewBox=/);
  });

  it("carries asOfDate for a year in progress and omits it on December 31", () => {
    const midYear = buildPublishingShareCard(
      sampleReport({
        year: 2026,
        currentYear: 2026,
        days: [{ date: "2026-06-15", posts: 1, words: 50 }],
      }),
      {
        siteName: "Example.com",
        siteAvatar: "",
        siteOrigin: "https://www.example.com",
        sitePathPrefix: "",
      },
    );
    expect(midYear.asOfDate).toBe("2026-06-15");
    expect(midYear.avatarUrl).toBeNull();
    expect(midYear.siteAddress).toBeNull();
    expect(midYear.fileName).toBe("publishing-stats-2026");

    const yearEnd = buildPublishingShareCard(
      sampleReport({
        year: 2026,
        currentYear: 2026,
        days: [{ date: "2026-12-31", posts: 1, words: 50 }],
      }),
      {
        siteName: "Example.com",
        siteAvatar: "",
        siteOrigin: "https://www.example.com",
        sitePathPrefix: "",
      },
    );
    expect(yearEnd.asOfDate).toBeNull();
  });

  it("returns empty highlights for a year with no posts", () => {
    const empty = buildPublishingShareCard(
      sampleReport({
        posts: 0,
        words: 0,
        activeDays: 0,
        months: [{ month: "2025-01", posts: 0, words: 0 }],
        days: [{ date: "2025-01-01", posts: 0, words: 0 }],
        hours: sampleHours(),
        topCollections: [],
        topDomains: [],
        topQuoteAuthors: [],
      }),
      {
        siteName: "Field Notes",
        siteAvatar: "",
        siteOrigin: "https://notes.example.com",
        sitePathPrefix: "",
      },
    );

    expect(empty.highlights).toEqual({
      longestStreakDays: 0,
      busiestMonth: null,
      busiestYear: null,
      busiestDay: null,
      avgWordsPerPost: 0,
    });
    expect(empty.rhythm).toBeNull();
  });

  it("summarizes each time-of-day rhythm window cleanly", () => {
    expect(summarizeWritingRhythm(sampleHours())).toBeNull();
    expect(summarizeWritingRhythm(sampleHours({ 7: 3, 14: 1 }))).toEqual({
      window: "morning",
      percent: 75,
      peakHour: 7,
      peakCount: 3,
    });
    expect(summarizeWritingRhythm(sampleHours({ 15: 4, 20: 1 }))).toEqual({
      window: "afternoon",
      percent: 80,
      peakHour: 15,
      peakCount: 4,
    });
    expect(summarizeWritingRhythm(sampleHours({ 19: 2, 20: 3 }))).toEqual({
      window: "evening",
      percent: 100,
      peakHour: 20,
      peakCount: 3,
    });
    expect(summarizeWritingRhythm(sampleHours({ 1: 3, 23: 2, 10: 5 }))).toEqual(
      {
        window: "morning",
        percent: 50,
        peakHour: 10,
        peakCount: 5,
      },
    );
  });

  it("builds an all-time card with cross-year streaks, busiest year, and a years × months heatmap", () => {
    const card = buildPublishingShareCard(
      sampleReport({
        year: null,
        firstYear: 2024,
        currentYear: 2026,
        posts: 20,
        words: 5000,
        activeDays: 4,
        months: [],
        years: [
          { year: 2024, posts: 5, words: 2000 },
          { year: 2025, posts: 8, words: 1200 },
          { year: 2026, posts: 7, words: 1800 },
        ],
        // Cross-year streak: Dec 31 -> Jan 1 -> Jan 2 = 3 days.
        days: [
          { date: "2024-06-01", posts: 5, words: 2000 },
          { date: "2025-12-31", posts: 2, words: 300 },
          { date: "2026-01-01", posts: 3, words: 400 },
          { date: "2026-01-02", posts: 1, words: 100 },
        ],
      }),
      {
        siteName: "Field Notes",
        siteAvatar: "",
        siteOrigin: "https://notes.example.com",
        sitePathPrefix: "",
      },
    );

    expect(card).toMatchObject({
      year: null,
      firstYear: 2024,
      currentYear: 2026,
      asOfDate: null,
      fileName: "publishing-stats-all",
      heatmap: { kind: "months" },
      months: [],
      highlights: {
        longestStreakDays: 3,
        busiestMonth: null,
        busiestYear: { year: 2025, posts: 8, words: 1200 },
        busiestDay: { date: "2024-06-01", posts: 5, words: 2000 },
        avgWordsPerPost: 250,
      },
    });
    expect(card.years).toHaveLength(3);
    const rows = card.heatmap?.kind === "months" ? card.heatmap.rows : [];
    expect(rows.map((row) => row.year)).toEqual([2024, 2025, 2026]);
  });

  it("draws an all-time card within a year as days across the year boundary", () => {
    const card = buildPublishingShareCard(
      sampleReport({
        year: null,
        firstYear: 2025,
        currentYear: 2026,
        months: [],
        days: [
          { date: "2025-11-20", posts: 1, words: 100 },
          { date: "2026-01-02", posts: 2, words: 200 },
        ],
      }),
      {
        siteName: "Field Notes",
        siteAvatar: "",
        siteOrigin: "https://notes.example.com",
        sitePathPrefix: "",
      },
    );

    expect(card.heatmap?.kind).toBe("span");
    const segments = card.heatmap?.kind === "span" ? card.heatmap.segments : [];
    expect(segments).toHaveLength(1);
    expect(segments[0]?.cells[0]?.date).toBe("2025-11-01");
    expect(segments[0]?.cells.at(-1)?.date).toBe("2026-03-31");
  });

  it("has no heatmap for an all-time card without posts", () => {
    const card = buildPublishingShareCard(
      sampleReport({ year: null, posts: 0, words: 0, days: [], months: [] }),
      {
        siteName: "Field Notes",
        siteAvatar: "",
        siteOrigin: "https://notes.example.com",
        sitePathPrefix: "",
      },
    );
    expect(card.heatmap).toBeNull();
  });

  it("formats share percentages and compact chart counts cleanly", () => {
    expect(formatSharePercent(0, 10)).toBe("0%");
    expect(formatSharePercent(17, 35)).toBe("49%");
    expect(formatSharePercent(1, 400)).toBe("<1%");
    expect(formatSharePercent(10, 10)).toBe("100%");

    expect(formatCompactCount(0)).toBe("");
    expect(formatCompactCount(485)).toBe("485");
    expect(formatCompactCount(1529)).toBe("1.5k");
    expect(formatCompactCount(2000)).toBe("2k");
    expect(formatCompactCount(4081)).toBe("4.1k");
    expect(formatCompactCount(9960)).toBe("10k");
    expect(formatCompactCount(19129)).toBe("19k");
    expect(formatCompactCount(1_240_000)).toBe("1.2M");
  });
});
