/**
 * The Stats page and its switch, through the real services: the page opens
 * on today, shows what the counters hold for the window asked for, says
 * where its record begins, ranks what it lists, any page or referrer in its
 * lists opens on its own, and the switch deletes the counts on the way off.
 */

import { describe, expect, it } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import { createI18n } from "../../../i18n/i18n.js";
import { settingsRoutes } from "../settings.js";
import type { ViewCountEntry } from "../../../lib/view-buffer.js";
import {
  shiftDayKey,
  VIEW_INTERNAL_REFERRER,
} from "../../../lib/view-counting.js";

const TODAY = new Date().toISOString().slice(0, 10);
const HOUR = `${TODAY}T00`;

/** `Nov 9` the way the page writes a day in English. */
function dayLabel(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1)));
}

function shiftDay(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

function fullDayLabel(day: string): string {
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));
}

function createApp(
  options: {
    demoMode?: boolean;
    sitePathPrefix?: string;
    locale?: "en" | "zh-Hans" | "zh-Hant";
  } = {},
) {
  const test = createTestApp({
    authenticated: true,
    demoMode: options.demoMode,
    sitePathPrefix: options.sitePathPrefix,
  });
  if (options.locale) {
    const i18n = createI18n(options.locale);
    test.app.use("/settings/*", async (c, next) => {
      c.set("lang", options.locale!);
      c.set("i18n", i18n);
      await next();
    });
  }
  test.app.route("/settings", settingsRoutes);
  return test;
}

function entry(
  overrides: Partial<ViewCountEntry> & { page: string },
): ViewCountEntry {
  return {
    siteId: "sit_test00000000000000000000000",
    day: TODAY,
    hour: HOUR,
    referrer: "",
    count: 1,
    ...overrides,
  };
}

/**
 * A post, a collection and the home page with views today, and a record
 * that began long before any window, so a longer window's total line talks
 * about the window. Fifty views: 43 of the post, 4 of the home page (two of
 * them from another page of the site), 3 of the collection.
 */
async function seed(
  services: ReturnType<typeof createApp>["services"],
  options: { since?: string } = {},
) {
  await services.settings.set(
    "STATS_SINCE",
    options.since ?? shiftDayKey(TODAY, -365),
  );
  const post = await services.posts.create({
    format: "note",
    title: "A well-read note",
    bodyMarkdown: "Body",
    status: "published",
  });
  const reading = await services.collections.create({
    slug: "reading",
    title: "Reading",
  });
  await services.stats.record(
    [
      entry({ page: post.id, referrer: "news.ycombinator.com", count: 41 }),
      entry({ page: post.id, count: 2 }),
      entry({ page: "/", count: 2 }),
      entry({ page: "/", referrer: VIEW_INTERNAL_REFERRER, count: 2 }),
      entry({ page: reading.id, count: 3 }),
    ],
    { dailyLimit: 0, today: TODAY },
  );
  return { post, reading };
}

describe("GET /settings/stats", () => {
  it("opens on today: the total, the hours, the ranked pages and referrers", async () => {
    const { app, services } = createApp();
    const { post, reading } = await seed(services);

    const res = await app.request("/settings/stats");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("50 views today");
    expect(html).toContain("Views per hour");
    // One slot per hour of the day; the one with views names its count for
    // the label a hovered slot shows.
    expect(html.match(/settings-stats-slot/g)).toHaveLength(24);
    expect(html).toContain('data-label="00:00: 50 views"');
    // The ranked list: the post first, with its share behind it.
    expect(html).toContain('settings-stats-rank">1<');
    expect(html).toContain("--stats-share:86%");
    expect(html).toContain("A well-read note");
    expect(html).toContain(`/settings/stats?page=${post.id}&amp;days=1`);
    expect(html).toContain(">Home<");
    expect(html).toContain(">Reading<");
    expect(html).toContain(`/settings/stats?page=${reading.id}&amp;days=1`);
    expect(html).toContain(">Collection<");
    // Referrers in order of size: the host, then direct, then internal.
    expect(html).toContain("news.ycombinator.com");
    expect(html.indexOf(">Direct<")).toBeLessThan(html.indexOf(">Internal<"));
    expect(html).toContain("Count page views");
  });

  it("says since when it has been counting while that day is in the window", async () => {
    const { app, services } = createApp();
    const began = shiftDayKey(TODAY, -2);
    await seed(services, { since: began });

    const week = await (await app.request("/settings/stats?days=7")).text();
    expect(week).toContain(`50 views since ${dayLabel(began)}`);
    // Four of the seven days were never counted: the baseline starts after
    // them, and the axis names today alone.
    expect(week).toContain(`style="--stats-start:${(4 / 7) * 100}%"`);
    expect(week).toContain("settings-stats-axis-single");
    expect(week).toContain(dayLabel(TODAY));
  });

  it("starts its record today when nothing was ever counted", async () => {
    const { app } = createApp();

    const today = await (await app.request("/settings/stats")).text();
    expect(today).toContain("0 views today");
    // Nothing to list: the total line has said so.
    expect(today).not.toContain("Referrers");
    expect(today).not.toContain(">Home<");

    const week = await (await app.request("/settings/stats?days=7")).text();
    expect(week).toContain(`0 views since ${dayLabel(TODAY)}`);
    expect(week).toContain("settings-stats-axis-single");
  });

  it("takes a window from ?days and ignores one it does not offer", async () => {
    const { app, services } = createApp();
    await seed(services);

    const week = await (await app.request("/settings/stats?days=7")).text();
    expect(week).toContain("50 views in the last 7 days");
    expect(week).toContain("Views per day");

    const month = await (await app.request("/settings/stats?days=30")).text();
    expect(month).toContain("50 views in the last 30 days");

    const odd = await (await app.request("/settings/stats?days=90")).text();
    expect(odd).toContain("50 views today");
  });

  it("opens one page of any kind, and answers 404 for a key that names nothing", async () => {
    const { app, services } = createApp();
    const { post, reading } = await seed(services);

    const res = await app.request(`/settings/stats?page=${post.id}`);
    expect(res.status).toBe(200);
    const postHtml = await res.text();
    expect(postHtml).toContain("43 views today");
    expect(postHtml).toContain("news.ycombinator.com");
    expect(postHtml).toContain(`href="/${post.slug}"`);
    // A page has no hours of its own, and one page's numbers list no pages.
    expect(postHtml).not.toContain("settings-stats-chart");
    expect(postHtml).not.toContain(">Home<");

    const month = await (
      await app.request(`/settings/stats?page=${post.id}&days=30`)
    ).text();
    expect(month).toContain("43 views in the last 30 days");
    expect(month).toContain("settings-stats-chart");

    const home = await (await app.request("/settings/stats?page=%2F")).text();
    expect(home).toContain(">Home<");
    expect(home).toContain("4 views today");
    expect(home).toContain(">Internal<");

    const collection = await (
      await app.request(`/settings/stats?page=${reading.id}`)
    ).text();
    expect(collection).toContain(">Reading<");
    expect(collection).toContain(">Collection<");
    expect(collection).toContain("3 views today");
    expect(collection).toContain('href="/reading"');

    for (const key of [
      "pst_00000000000000000000000001",
      "%2Fnowhere",
      "nonsense",
    ]) {
      const missing = await app.request(`/settings/stats?page=${key}`);
      expect(missing.status).toBe(404);
    }
  });

  it("opens one referrer with the pages it sent readers to, and answers 404 for one never seen", async () => {
    const { app, services } = createApp();
    const { post, reading } = await seed(services);

    // Every referrer row of the site's list is a link, Other apart.
    const overview = await (await app.request("/settings/stats")).text();
    expect(overview).toContain(
      'href="/settings/stats?referrer=news.ycombinator.com&amp;days=1"',
    );
    expect(overview).toContain('href="/settings/stats?referrer=&amp;days=1"');
    expect(overview).toContain(
      'href="/settings/stats?referrer=%2F&amp;days=1"',
    );
    // And so is every referrer row of one page's numbers.
    const postPage = await (
      await app.request(`/settings/stats?page=${post.id}&days=7`)
    ).text();
    expect(postPage).toContain(
      'href="/settings/stats?referrer=news.ycombinator.com&amp;days=7"',
    );

    const res = await app.request(
      "/settings/stats?referrer=news.ycombinator.com",
    );
    expect(res.status).toBe(200);
    const hn = await res.text();
    expect(hn).toContain("41 views today");
    expect(hn).toContain('settings-stats-rank">1<');
    expect(hn).toContain("A well-read note");
    expect(hn).toContain(`href="/settings/stats?page=${post.id}&amp;days=1"`);
    // The window switch stays on this referrer.
    expect(hn).toContain(
      'href="/settings/stats?referrer=news.ycombinator.com&amp;days=7"',
    );
    // A referrer has no hours of its own, and one referrer's numbers list no referrers.
    expect(hn).not.toContain("settings-stats-chart");
    expect(hn).not.toContain(">Referrers<");
    expect(hn).not.toContain("Count page views");

    const month = await (
      await app.request("/settings/stats?referrer=news.ycombinator.com&days=30")
    ).text();
    expect(month).toContain("41 views in the last 30 days");
    expect(month).toContain("settings-stats-chart");

    // Direct, by its empty key: the home page, the collection and the post.
    const direct = await (
      await app.request("/settings/stats?referrer=")
    ).text();
    expect(direct).toContain(">Direct<");
    expect(direct).toContain("7 views today");
    expect(direct).toContain(">Home<");
    expect(direct).toContain(">Reading<");
    expect(direct).toContain(
      `href="/settings/stats?page=${reading.id}&amp;days=1"`,
    );

    const internal = await (
      await app.request("/settings/stats?referrer=%2F")
    ).text();
    expect(internal).toContain(">Internal<");
    expect(internal).toContain("2 views today");
    expect(internal).toContain(">Home<");

    for (const key of ["reddit.com", "%2A"]) {
      const missing = await app.request(`/settings/stats?referrer=${key}`);
      expect(missing.status).toBe(404);
    }
  });

  it("says so when stats are off", async () => {
    const { app, services } = createApp();
    await services.stats.setEnabled(false, { today: TODAY });

    const html = await (await app.request("/settings/stats")).text();
    expect(html).toContain("Traffic stats are off.");
    expect(html).not.toContain("views today");
  });
});

describe("POST /settings/stats", () => {
  const window = { days: 30, today: TODAY, hour: HOUR };

  it("turns counting off and deletes the counts", async () => {
    const { app, services } = createApp();
    await seed(services);

    const res = await app.request("/settings/stats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(200);
    expect(await services.settings.get("STATS_ENABLED")).toBe("false");
    expect(await services.settings.get("STATS_SINCE")).toBeNull();
    expect((await services.stats.getOverview(window)).total).toBe(0);
  });

  it("starts a new record when turned back on", async () => {
    const { app, services } = createApp();
    await services.stats.setEnabled(false, { today: TODAY });

    const res = await app.request("/settings/stats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ enabled: true }),
    });
    expect(res.status).toBe(200);
    expect(await services.settings.get("STATS_ENABLED")).toBe("true");
    expect(await services.settings.get("STATS_SINCE")).toBe(TODAY);
  });

  it("refuses in demo mode", async () => {
    const { app, services } = createApp({ demoMode: true });
    await seed(services);

    const res = await app.request("/settings/stats", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
      },
      body: JSON.stringify({ enabled: false }),
    });
    expect(res.status).toBe(403);
    expect((await services.stats.getOverview(window)).total).toBe(50);
  });
});

describe("GET /settings/publishing", () => {
  it("shows one year with its formats, months, and days", async () => {
    const { app, services } = createApp();
    await services.posts.create({
      format: "note",
      title: "Hello",
      bodyMarkdown: "世界",
      publishedAt: Date.UTC(2024, 1, 29, 12) / 1000,
      status: "published",
    });
    const res = await app.request("/settings/publishing?year=2024");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<strong>2024</strong>");
    expect(html).toContain("<dt>Words</dt><dd>3</dd>");
    expect(html).toContain(
      'href="/archive?format=note&amp;title=any&amp;year=2024"',
    );
    expect(html).toContain(
      '<span class="publishing-format-name">Titled notes</span>',
    );
    expect(html).toContain('data-label="Feb 29: 1 post, 3 words"');
    expect(html).toContain('class="publishing-calendar-legend"');
    expect(html).toContain('class="publishing-highlights"');
    expect(html).toContain("<dt>Longest streak</dt><dd>1 day</dd>");
    expect(html).toContain("<dt>Busiest month</dt>");
    expect(html).toContain("<dt>Average per post</dt><dd>3 words</dd>");
    expect(html).toContain('class="publishing-rhythm"');
    expect(html).toContain("Afternoon writer · 100% from 12–6 PM");
    expect(html).toContain("data-peak");
    expect(html).toContain('class="publishing-monthly"');
    expect(html).toContain('<span class="publishing-monthly-label">Dec</span>');
    // The first year has no earlier one to go back to; multi-year site shows All tab.
    expect(html).not.toContain('aria-label="Previous year"');
    expect(html).toContain('href="/settings/publishing?year=2025"');
    expect(html).toContain('href="/settings/publishing?year=all"');
    // Share button sits in the top toolbar beside the year switcher.
    expect(html).toContain('class="publishing-toolbar"');
    expect(html).toContain(
      'data-publishing-share="/settings/publishing/card?year=2024"',
    );
    expect(html).toContain('href="#icon-share"');
    expect(html.indexOf('class="publishing-toolbar"')).toBeLessThan(
      html.indexOf('class="publishing-totals"'),
    );
  });

  it("shows all-time totals, by-year and by-format tables for ?year=all", async () => {
    const { app, services } = createApp();
    await services.posts.create({
      format: "note",
      title: "Earlier",
      bodyMarkdown: "one two",
      publishedAt: Date.UTC(2024, 5, 1, 12) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "link",
      title: "Later",
      url: "https://example.org",
      publishedAt: Date.UTC(2025, 2, 10, 12) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing?year=all");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<dt>Posts</dt><dd>2</dd>");
    expect(html).toContain("<dt>Words</dt><dd>4</dd>");
    expect(html).toContain("<dt>Days published</dt><dd>2</dd>");
    // All tab is active; no By month table.
    expect(html).toMatch(
      /href="\/settings\/publishing\?year=all"[^>]*aria-current="page"/,
    );
    expect(html).not.toContain("By month");
    // More than a year since the first post: years × months, from 2024 on.
    expect(html).toContain('data-heatmap="months"');
    // One-letter month names; a phone names only every third month.
    expect(html).toContain('<span class="publishing-matrix-month">J</span>');
    expect(html).toContain(
      '<span class="publishing-matrix-month" data-minor="">F</span>',
    );
    expect(html).toContain('<span class="publishing-matrix-year">2024</span>');
    expect(html).toContain(
      `<span class="publishing-matrix-year">${TODAY.slice(0, 4)}</span>`,
    );
    // Tiles carry no numbers: the readout gives a month's counts, and the
    // row ends with the year's total.
    expect(html).toContain('data-label="Jun 2024: 1 post, 3 words"></span>');
    expect(html).toContain('data-label="Jul 2024: 0 posts, 0 words"></span>');
    expect(html).toContain(
      '<span class="publishing-matrix-total">1 post</span>',
    );
    // May 2024 comes before the first post: not counted, so no readout.
    expect(html).not.toContain('data-label="May 2024');
    expect(html).toContain('class="publishing-matrix-cell" data-future=""');
    expect(html).toContain('class="publishing-highlights"');
    expect(html).toContain("<dt>Busiest year</dt>");
    expect(html).toContain("<dt>Average per post</dt><dd>2 words</dd>");
    // By format and curated top lists come before By year; format links open unfiltered-by-year Archive.
    expect(html.indexOf("By format")).toBeLessThan(
      html.indexOf("Top shared sites"),
    );
    expect(html.indexOf("Top shared sites")).toBeLessThan(
      html.indexOf("By year"),
    );
    expect(html).toContain('href="/archive?format=note&amp;title=any"');
    expect(html).toContain(
      '<span class="publishing-format-name">Titled notes</span>',
    );
    expect(html).toContain(
      'data-publishing-share="/settings/publishing/card?year=all"',
    );
  });

  it("draws all time within a year as days across the year boundary", async () => {
    const { app, services } = createApp();
    const first = shiftDay(TODAY, -40);
    await services.posts.create({
      format: "note",
      bodyMarkdown: "first",
      publishedAt: Date.parse(`${first}T12:00:00Z`) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "note",
      bodyMarkdown: "second",
      publishedAt: Date.parse(`${TODAY}T00:30:00Z`) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing?year=all");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-heatmap="span"');
    expect(html).not.toContain("publishing-matrix");
    // Day readouts name the year, since the span may cross one.
    expect(html).toContain(
      `data-label="${fullDayLabel(first)}: 1 post, 1 word"`,
    );
    // The day before the first post is not counted, so it is not drawn.
    expect(html).not.toContain(
      `data-label="${fullDayLabel(shiftDay(first, -1))}:`,
    );
  });

  it("falls back to the current year for a year it cannot read and hides share with no posts", async () => {
    const { app } = createApp();
    const res = await app.request("/settings/publishing?year=soon");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<strong>${TODAY.slice(0, 4)}</strong>`);
    expect(html).toContain("Nothing published yet.");
    expect(html).not.toContain("publishing-highlights");
    expect(html).not.toContain("publishing-rhythm");
    expect(html).not.toContain("Top collections");
    expect(html).not.toContain("Top shared sites");
    expect(html).not.toContain("Most quoted");
    expect(html).not.toContain("data-publishing-share");
    // Single-year site hides the All tab.
    expect(html).not.toContain('href="/settings/publishing?year=all"');
  });
});

describe("GET /settings/publishing/card", () => {
  it("renders a full past year's card with totals, calendar, formats, footer, and private cache headers", async () => {
    const { app, services } = createApp({ sitePathPrefix: "/blog" });
    await services.settings.set("SITE_NAME", "Field Notes");
    await services.posts.create({
      format: "note",
      title: "Secret Private Title",
      bodyMarkdown: "世界",
      visibility: "private",
      publishedAt: Date.UTC(2024, 1, 29, 12) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "quote",
      quoteText: "Quiet tools last.",
      title: "Author",
      publishedAt: Date.UTC(2024, 1, 29, 13) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "link",
      title: "Private link",
      url: "https://secret.internal.example/doc",
      visibility: "private",
      publishedAt: Date.UTC(2024, 1, 29, 14) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "note",
      title: "Unpublished Draft",
      bodyMarkdown: "Should not count",
      status: "draft",
    });

    const res = await app.request("/settings/publishing/card?year=2024");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");

    const html = await res.text();
    expect(html).toContain('class="share-card share-card-publishing"');
    expect(html).toContain("data-share-card");
    expect(html).toContain("data-share-card-uncut");
    expect(html).toContain('data-file-name="publishing-stats-2024"');
    expect(html).toContain(
      '<h2 class="share-publishing-title">My 2024 Blog in Review</h2>',
    );
    // Completed past year shows only the site address in the cover meta, no cutoff date.
    expect(html).toContain(
      '<p class="share-publishing-meta">localhost:3000/blog</p>',
    );
    expect(html).not.toContain("Through ");
    // Private note + quote + private link: 3 posts, 10 words, 1 active day.
    expect(html).toContain("<dt>Posts</dt><dd>3</dd>");
    expect(html).toContain("<dt>Words</dt><dd>10</dd>");
    expect(html).toContain("<dt>Days published</dt><dd>1</dd>");
    // Calendar legend, four rhythm highlights, and 24-hour rhythm card.
    expect(html).toContain('class="share-publishing-legend"');
    expect(html).toContain("<dt>Longest streak</dt><dd>1 day</dd>");
    expect(html).toContain("<dt>Busiest month</dt>");
    expect(html).toContain("<span>Feb</span>");
    expect(html).toContain("<dt>Busiest day</dt>");
    expect(html).toContain("<span>Feb 29</span>");
    expect(html).toContain("<dt>Average per post</dt><dd>3 words</dd>");
    expect(html).toContain('class="share-publishing-rhythm"');
    expect(html).toContain("Afternoon writer · 100% from 12–6 PM");
    // Reader-listed quote author appears before By month; private link domain never leaks.
    expect(html).toContain(
      '<span class="share-publishing-section-title">Most quoted</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-ranked-label">Author</span>',
    );
    expect(html).not.toContain("Top shared sites");
    expect(html).not.toContain("secret.internal.example");
    // By format strip, curated top lists, and By month mirror chart in narrative order.
    expect(html).toContain(
      '<span class="share-publishing-section-title">By format</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-format-name">Titled notes</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-format-name">Quotes</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-section-title">By month</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-monthly-label">Dec</span>',
    );
    expect(html.indexOf("By format")).toBeLessThan(html.indexOf("Most quoted"));
    expect(html.indexOf("Most quoted")).toBeLessThan(html.indexOf("By month"));
    // Counts private posts without leaking any post titles or bodies.
    expect(html).not.toContain("Secret Private Title");
    expect(html).not.toContain("Quiet tools last.");
    expect(html).not.toContain("Unpublished Draft");
    // Past leap year: all 366 days counted with discrete 0–4 levels, none marked as future.
    expect(
      html.match(/data-level="[0-4]" style="grid-row:\d+;grid-column:\d+"/g),
    ).toHaveLength(366);
    expect(html).not.toContain("data-future");
    // No uploaded avatar: cover omits the image while the footer falls back to the site initial.
    expect(html).not.toContain("share-publishing-avatar");
    expect(html).toContain(
      '<span class="share-card-avatar" aria-hidden="true">F</span>',
    );
    // Footer carries site identity, prefixed address, and inline QR SVG,
    // with no platform watermark on the card or mat.
    expect(html).toContain('class="share-card-site">Field Notes<');
    expect(html).toContain('class="share-card-address">localhost:3000/blog<');
    expect(html).toMatch(/class="share-card-qr"><svg[^>]*viewBox=/);
    expect(html).not.toContain("share-publishing-brand");
    expect(html).not.toContain("Built with Jant");
    expect(html).not.toContain("jant.me");
  });

  it("renders the configured site avatar in both the cover and the footer", async () => {
    const { app, services } = createApp();
    await services.settings.set("SITE_NAME", "Field Notes");
    await services.settings.set(
      "SITE_AVATAR",
      "media/sit_test/assets/avatar/med_avatar.png",
    );

    const res = await app.request("/settings/publishing/card?year=2025");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(
      '<img class="share-publishing-avatar" src="/media/sit_test/assets/avatar/med_avatar.png" alt=""/>',
    );
    expect(html).toContain(
      '<img class="share-card-avatar" src="/media/sit_test/assets/avatar/med_avatar.png" alt=""/>',
    );
  });

  it("marks days after today as future outlines in the current year and falls back on bad years", async () => {
    const { app } = createApp();
    const res = await app.request("/settings/publishing/card?year=soon");
    expect(res.status).toBe(200);
    const html = await res.text();
    const currentYear = TODAY.slice(0, 4);
    expect(html).toContain(
      `<h2 class="share-publishing-title">My ${currentYear} Blog in Review</h2>`,
    );
    expect(html).toContain(`data-file-name="publishing-stats-${currentYear}"`);
    // Unless today is December 31, at least one day in the year is still ahead,
    // and the cover notes the snapshot cutoff date.
    if (!TODAY.endsWith("-12-31")) {
      expect(html).toContain("data-future");
      expect(html).toContain("Through ");
    }
    // Empty year omits highlights, format strip, and monthly chart.
    expect(html).not.toContain("share-publishing-highlights");
    expect(html).not.toContain("share-publishing-format-strip");
    expect(html).not.toContain("share-publishing-monthly-card");
  });

  it("renders an all-time card with year range, busiest year, by-year and by-format tables", async () => {
    const { app, services } = createApp();
    await services.posts.create({
      format: "note",
      title: "First",
      bodyMarkdown: "one two",
      publishedAt: Date.UTC(2024, 5, 1, 12) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "quote",
      quoteText: "Quiet tools",
      publishedAt: Date.UTC(2025, 2, 10, 12) / 1000,
      status: "published",
    });
    await services.posts.create({
      format: "note",
      bodyMarkdown: "Another",
      publishedAt: Date.UTC(2025, 2, 10, 14) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing/card?year=all");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    const html = await res.text();
    const currentYear = TODAY.slice(0, 4);
    expect(html).toContain('data-file-name="publishing-stats-all"');
    expect(html).toContain(
      '<h2 class="share-publishing-title">My Blog Stats</h2>',
    );
    expect(html).toContain(`2024–${currentYear}</p>`);
    expect(html).toContain("<dt>Posts</dt><dd>3</dd>");
    expect(html).toContain("<dt>Busiest year</dt>");
    expect(html).toContain("<span>2025</span>");
    expect(html).toContain("<span>Mar 10, 2025</span>");
    expect(html).toContain(
      '<span class="share-publishing-section-title">By format</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-section-title">By year</span>',
    );
    expect(html.indexOf("By format")).toBeLessThan(html.indexOf("By year"));
    // More than a year since the first post: years × months heatmap.
    expect(html).toMatch(
      /class="share-publishing-calendar-card" data-heatmap="months"/,
    );
    expect(html).toContain(
      '<span class="share-publishing-matrix-total">2 posts</span>',
    );
    expect(html).toContain(
      '<span class="share-publishing-matrix-year">2024</span>',
    );
    expect(html).toContain(
      'class="share-publishing-matrix-cell" data-future=""></span>',
    );
    expect(html).toContain(
      'class="share-publishing-matrix-cell" data-level="0"',
    );
    expect(html).not.toContain('class="share-publishing-grid"');
    expect(html).not.toContain("share-publishing-highlights-top");
    expect(html).not.toContain("share-publishing-monthly-card");
  });

  it("draws an all-time card within a year as days, outlining those before the first post", async () => {
    const { app, services } = createApp();
    await services.posts.create({
      format: "note",
      bodyMarkdown: "first",
      publishedAt: Date.parse(`${shiftDay(TODAY, -40)}T12:00:00Z`) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing/card?year=all");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('class="share-publishing-grid"');
    expect(html).toContain('data-level="3"');
    expect(html).toContain('data-future=""');
    expect(html).not.toContain("share-publishing-matrix");
  });

  it("sets the card's language and month names from the author's locale", async () => {
    const { app, services } = createApp({ locale: "zh-Hans" });
    await services.posts.create({
      format: "note",
      title: "测试",
      bodyMarkdown: "正文",
      publishedAt: Date.UTC(2025, 5, 1, 12) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing/card?year=2025");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('lang="zh-Hans"');
    expect(html).toContain(">1月<");
    expect(html).toContain(">7月<");
    expect(html).toContain(">12月<");
  });
});
