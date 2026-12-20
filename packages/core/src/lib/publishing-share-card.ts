/**
 * Publishing stats share card assembly.
 *
 * "Share as image" on the publishing stats page paints either one year or the
 * site's all-time totals as a tall editorial report sheet on the same warm mat
 * as a post's card: cover masthead and headline totals, activity heatmap and
 * writing rhythm highlights, posts and words by format and
 * by month (or by year for all time), and the site's colophon footer with a QR
 * code to the home page. The author's own numbers, so private posts count here
 * as they do on the page: the card shows counts, never a post.
 */

import { renderSVG } from "uqr";
import type {
  PublishingCounts,
  PublishingDay,
  PublishingFormat,
  PublishingMonth,
  PublishingReport,
  PublishingTopCollection,
  PublishingTopEntry,
  PublishingYear,
} from "../services/publishing.js";
import {
  layoutPublishingHeatmap,
  type PublishingHeatmap,
} from "./publishing-calendar.js";
import {
  storagePath,
  toSiteAddress,
  type ShareCardSite,
} from "./share-card.js";
import { buildSiteUrl } from "./url.js";
import { shiftDayKey } from "./view-counting.js";

export type WritingRhythmWindow =
  "morning" | "afternoon" | "evening" | "late_night";

/** Summary of when in the day the author publishes most often. */
export interface WritingRhythmSummary {
  /** Dominant part of the day (`morning` 06–11, `afternoon` 12–17, `evening` 18–21, `late_night` 22–05). */
  window: WritingRhythmWindow;
  /** Whole-percentage share of posts published during `window`. */
  percent: number;
  /** Hour (`0`..`23`) with the most posts (ties broken by earliest hour). */
  peakHour: number;
  /** Post count during `peakHour`. */
  peakCount: number;
}

/** Rhythm highlights derived from the selected period's daily, monthly, or yearly counts. */
export interface PublishingShareCardHighlights {
  /** Longest run of consecutive days with at least one post (0 if none). */
  longestStreakDays: number;
  /** Month with the most posts in a single-year card; null for all time or if none. */
  busiestMonth: PublishingMonth | null;
  /** Year with the most posts in an all-time card; null for a single year or if none. */
  busiestYear: PublishingYear | null;
  /** Day with the most posts (ties broken by words, then earliest); null if none. */
  busiestDay: PublishingDay | null;
  /** Mean words per published post, rounded to the nearest whole word (0 if none). */
  avgWordsPerPost: number;
}

export interface PublishingShareCardView extends PublishingCounts {
  /** Selected calendar year, or `null` for the all-time card. */
  year: number | null;
  firstYear: number;
  currentYear: number;
  /**
   * Last counted date (`YYYY-MM-DD`) when a single year is still in progress,
   * or null once complete or in the all-time card.
   */
  asOfDate: string | null;
  /** Days in the period with at least one post. */
  activeDays: number;
  formats: Record<PublishingFormat, PublishingCounts>;
  /** Every counted month of the year, January first (empty for all time). */
  months: PublishingMonth[];
  /** Every year from the first post to the current year (populated for all time). */
  years: PublishingYear[];
  /**
   * The year's days in two halves; for all time, every day since the first
   * post or years × months, as the page draws it. Null without posts to place.
   */
  heatmap: PublishingHeatmap | null;
  highlights: PublishingShareCardHighlights;
  /** Published post count per local hour of day (`0`..`23`). */
  hours: number[];
  /** Dominant time-of-day writing summary, or null when the period has no posts. */
  rhythm: WritingRhythmSummary | null;
  topCollections: PublishingTopCollection[];
  topDomains: PublishingTopEntry[];
  topQuoteAuthors: PublishingTopEntry[];
  siteName: string;
  /** Same-origin URL of the site avatar, or null when the site has none. */
  avatarUrl: string | null;
  /** Host and path prefix under the site name; null when the name says it. */
  siteAddress: string | null;
  /** QR code for the site's home page, as SVG markup from `uqr`. */
  qrSvg: string;
  /** Name for the saved PNG, without extension. */
  fileName: string;
}

function isBetterPeak(
  candidate: PublishingCounts,
  current: PublishingCounts | null,
): boolean {
  if (candidate.posts <= 0) return false;
  if (!current) return true;
  if (candidate.posts !== current.posts) return candidate.posts > current.posts;
  return candidate.words > current.words;
}

/**
 * Derive rhythm highlights (longest streak, busiest month or year, busiest day,
 * and mean words per post) from a publishing report.
 *
 * @param report - Single-year or all-time publishing report
 * @returns Computed highlights for both the publishing stats page and share card
 *
 * @example
 * ```ts
 * const highlights = buildPublishingHighlights(report);
 * highlights.longestStreakDays; // 5
 * ```
 */
export function buildPublishingHighlights(
  report: PublishingReport,
): PublishingShareCardHighlights {
  let longestStreakDays = 0;
  let currentStreak = 0;
  let prevActiveDate: string | null = null;
  let busiestDay: PublishingDay | null = null;
  for (const day of report.days) {
    if (day.posts > 0) {
      currentStreak =
        prevActiveDate !== null && shiftDayKey(prevActiveDate, 1) === day.date
          ? currentStreak + 1
          : 1;
      prevActiveDate = day.date;
      if (currentStreak > longestStreakDays) longestStreakDays = currentStreak;
      if (isBetterPeak(day, busiestDay)) busiestDay = day;
    } else {
      currentStreak = 0;
      prevActiveDate = null;
    }
  }

  let busiestMonth: PublishingMonth | null = null;
  if (report.year !== null) {
    for (const month of report.months) {
      if (isBetterPeak(month, busiestMonth)) busiestMonth = month;
    }
  }

  let busiestYear: PublishingYear | null = null;
  if (report.year === null) {
    for (const year of report.years) {
      if (isBetterPeak(year, busiestYear)) busiestYear = year;
    }
  }

  return {
    longestStreakDays,
    busiestMonth,
    busiestYear,
    busiestDay,
    avgWordsPerPost:
      report.posts > 0 ? Math.round(report.words / report.posts) : 0,
  };
}

const RHYTHM_WINDOWS: ReadonlyArray<{
  window: WritingRhythmWindow;
  hours: readonly number[];
}> = [
  { window: "morning", hours: [6, 7, 8, 9, 10, 11] },
  { window: "afternoon", hours: [12, 13, 14, 15, 16, 17] },
  { window: "evening", hours: [18, 19, 20, 21] },
  { window: "late_night", hours: [22, 23, 0, 1, 2, 3, 4, 5] },
];

/**
 * Summarize a 24-hour publishing histogram into the author's dominant time of
 * day and peak posting hour.
 *
 * @param hours - Array of 24 post counts indexed by local hour (`0`..`23`)
 * @returns Dominant time-of-day window and peak hour, or `null` if no posts
 *
 * @example
 * ```ts
 * const summary = summarizeWritingRhythm(report.hours);
 * summary?.window; // "late_night"
 * ```
 */
export function summarizeWritingRhythm(
  hours: readonly number[],
): WritingRhythmSummary | null {
  let total = 0;
  let peakHour = 0;
  let peakCount = 0;
  for (let h = 0; h < 24; h++) {
    const count = hours[h] ?? 0;
    total += count;
    if (count > peakCount) {
      peakCount = count;
      peakHour = h;
    }
  }
  if (total <= 0) return null;

  let bestWindow: WritingRhythmWindow = "morning";
  let bestCount = -1;
  for (const entry of RHYTHM_WINDOWS) {
    let count = 0;
    for (const h of entry.hours) {
      count += hours[h] ?? 0;
    }
    if (count > bestCount) {
      bestCount = count;
      bestWindow = entry.window;
    }
  }

  return {
    window: bestWindow,
    percent: Math.round((bestCount / total) * 100),
    peakHour,
    peakCount,
  };
}

/**
 * Format a part-to-whole share as a whole percentage, showing `<1%` for small
 * non-zero shares so active categories never appear as `0%`.
 *
 * @param count - Numerator count
 * @param total - Total count across all categories
 * @returns Percentage string such as `"49%"`, `"<1%"`, or `"0%"`
 *
 * @example
 * ```ts
 * formatSharePercent(17, 35); // "49%"
 * formatSharePercent(1, 400); // "<1%"
 * ```
 */
export function formatSharePercent(count: number, total: number): string {
  if (count <= 0 || total <= 0) return "0%";
  const pct = Math.round((count / total) * 100);
  return pct === 0 ? "<1%" : `${pct}%`;
}

/**
 * Abbreviate a count to at most four characters for direct annotations on
 * dense charts (such as the 12-month mirror chart).
 *
 * @param value - Non-negative integer count
 * @returns Compact string (`"485"`, `"4.1k"`, `"19k"`, `"1.2M"`), or `""` for 0
 *
 * @example
 * ```ts
 * formatCompactCount(4081); // "4.1k"
 * formatCompactCount(19129); // "19k"
 * ```
 */
export function formatCompactCount(value: number): string {
  if (value <= 0) return "";
  if (value < 1000) return String(Math.round(value));
  if (value < 10_000) {
    const thousands = Math.round(value / 100) / 10;
    return thousands >= 10 ? "10k" : `${thousands}k`;
  }
  if (value < 1_000_000) return `${Math.round(value / 1000)}k`;
  const millions = Math.round(value / 100_000) / 10;
  return `${millions}M`;
}

/**
 * Build the share card for one year or all time of a publishing report.
 *
 * @param report - The publishing report the page shows
 * @param site - Site name, avatar, and the origin the QR code points at
 * @returns Render-ready card view
 *
 * @example
 * ```ts
 * const card = buildPublishingShareCard(report, site);
 * card.fileName; // "publishing-stats-2026" or "publishing-stats-all"
 * ```
 */
export function buildPublishingShareCard(
  report: PublishingReport,
  site: ShareCardSite,
): PublishingShareCardView {
  const lastDay = report.days.at(-1)?.date ?? null;
  const asOfDate =
    report.year !== null &&
    report.year === report.currentYear &&
    lastDay !== null &&
    lastDay < `${report.year}-12-31`
      ? lastDay
      : null;

  return {
    year: report.year,
    firstYear: report.firstYear,
    currentYear: report.currentYear,
    asOfDate,
    posts: report.posts,
    words: report.words,
    activeDays: report.activeDays,
    formats: report.formats,
    months: report.year !== null ? report.months : [],
    years: report.year === null ? report.years : [],
    heatmap: layoutPublishingHeatmap(report),
    highlights: buildPublishingHighlights(report),
    hours: report.hours,
    rhythm: summarizeWritingRhythm(report.hours),
    topCollections: report.topCollections,
    topDomains: report.topDomains,
    topQuoteAuthors: report.topQuoteAuthors,
    siteName: site.siteName,
    avatarUrl: site.siteAvatar
      ? storagePath(site.siteAvatar, site.sitePathPrefix)
      : null,
    siteAddress: toSiteAddress(site),
    qrSvg: renderSVG(buildSiteUrl(site.siteOrigin, site.sitePathPrefix), {
      ecc: "M",
      border: 2,
    }),
    fileName:
      report.year !== null
        ? `publishing-stats-${report.year}`
        : "publishing-stats-all",
  };
}
