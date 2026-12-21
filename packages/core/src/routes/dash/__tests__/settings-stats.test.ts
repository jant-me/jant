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

function weekLabel(start: string, end: string): string {
  const format = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const at = (day: string) => new Date(`${day}T00:00:00Z`);
  return start === end
    ? format.format(at(start))
    : format.formatRange(at(start), at(end));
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
    // A row of weeks per year, from the first post's year to this one.
    expect(html).toContain('data-heatmap="weeks"');
    expect(html).toContain('<span class="publishing-years-label">2024</span>');
    expect(html).toContain(
      `<span class="publishing-years-label">${TODAY.slice(0, 4)}</span>`,
    );
    // A week reads out its days in the year, its posts, and its words.
    expect(html).toContain(
      `data-label="${weekLabel("2024-05-27", "2024-06-02")}: 1 post, 3 words"`,
    );
    // Weeks before the first post are drawn as weeks without posts.
    expect(html).toContain(
      `data-label="${weekLabel("2024-01-01", "2024-01-07")}: 0 posts, 0 words"`,
    );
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

  it("draws all time as weeks even within a year, ending this week today", async () => {
    const { app, services } = createApp();
    const first = shiftDay(TODAY, -40);
    await services.posts.create({
      format: "note",
      bodyMarkdown: "first",
      publishedAt: Date.parse(`${first}T12:00:00Z`) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing?year=all");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-heatmap="weeks"');
    // This week runs from its Monday (or January 1) to today.
    const weekday = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = shiftDay(TODAY, -weekday);
    const start =
      monday.slice(0, 4) === TODAY.slice(0, 4)
        ? monday
        : `${TODAY.slice(0, 4)}-01-01`;
    expect(html).toContain(`data-label="${weekLabel(start, TODAY)}: 0 posts`);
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
    // A row of weeks per year, in the year calendar's levels.
    expect(html).toMatch(
      /class="share-publishing-calendar-card" data-heatmap="weeks"/,
    );
    expect(html).toContain(
      '<span class="share-publishing-years-label">2024</span>',
    );
    expect(html).toMatch(
      /class="share-publishing-weeks"><span data-level="0" style="grid-column:1">/,
    );
    expect(html).not.toContain('class="share-publishing-grid"');
    expect(html).not.toContain("share-publishing-highlights-top");
    expect(html).not.toContain("share-publishing-monthly-card");
  });

  it("outlines weeks after today on an all-time card", async () => {
    const { app, services } = createApp();
    await services.posts.create({
      format: "note",
      bodyMarkdown: "first",
      publishedAt: Date.UTC(2024, 5, 1, 12) / 1000,
      status: "published",
    });

    const res = await app.request("/settings/publishing/card?year=all");
    expect(res.status).toBe(200);
    const html = await res.text();
    const rows = html.match(/class="share-publishing-weeks">/g) ?? [];
    expect(rows.length).toBe(Number(TODAY.slice(0, 4)) - 2023);
    // A week still to come this year is an outline; one counted never is.
    const futureWeeks = (html.match(/data-future=""/g) ?? []).length;
    const weekday = (new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7;
    const lastMonday = shiftDay(TODAY, 7 - weekday);
    expect(futureWeeks > 0).toBe(lastMonday.slice(0, 4) === TODAY.slice(0, 4));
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
