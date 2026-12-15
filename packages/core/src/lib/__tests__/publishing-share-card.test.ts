import { describe, expect, it } from "vitest";
import type { PublishingReport } from "../../services/publishing.js";
import { buildPublishingShareCard } from "../publishing-share-card.js";

function sampleReport(
  overrides: Partial<PublishingReport> = {},
): PublishingReport {
  return {
    year: 2025,
    firstYear: 2024,
    currentYear: 2026,
    posts: 12,
    words: 4321,
    activeDays: 9,
    formats: {
      titled: { posts: 3, words: 3000 },
      untitled: { posts: 5, words: 900 },
      link: { posts: 2, words: 221 },
      quote: { posts: 2, words: 200 },
    },
    months: [],
    years: [],
    days: [
      { date: "2025-01-01", posts: 2, words: 120 },
      { date: "2025-07-04", posts: 1, words: 80 },
    ],
    ...overrides,
  };
}

describe("buildPublishingShareCard", () => {
  it("assembles totals, formats, calendar halves, avatar, address, QR code, and file name", () => {
    const card = buildPublishingShareCard(sampleReport(), {
      siteName: "Field Notes",
      siteAvatar: "avatars/site/face.webp",
      siteOrigin: "https://notes.example.com",
      sitePathPrefix: "/blog",
    });

    expect(card).toMatchObject({
      year: 2025,
      posts: 12,
      words: 4321,
      activeDays: 9,
      formats: {
        titled: { posts: 3, words: 3000 },
        untitled: { posts: 5, words: 900 },
        link: { posts: 2, words: 221 },
        quote: { posts: 2, words: 200 },
      },
      siteName: "Field Notes",
      avatarUrl: "/blog/avatars/site/face.webp",
      siteAddress: "notes.example.com/blog",
      fileName: "publishing-stats-2025",
    });
    expect(card.calendar).toHaveLength(2);
    expect(card.calendar[0]?.cells).toHaveLength(181);
    expect(card.calendar[1]?.cells).toHaveLength(184);
    expect(card.qrSvg).toMatch(/^<svg[^>]*viewBox=/);
  });

  it("omits avatarUrl without a site avatar and siteAddress when siteName already says it", () => {
    const card = buildPublishingShareCard(sampleReport({ year: 2026 }), {
      siteName: "Example.com",
      siteAvatar: "",
      siteOrigin: "https://www.example.com",
      sitePathPrefix: "",
    });

    expect(card.avatarUrl).toBeNull();
    expect(card.siteAddress).toBeNull();
    expect(card.fileName).toBe("publishing-stats-2026");
  });
});
