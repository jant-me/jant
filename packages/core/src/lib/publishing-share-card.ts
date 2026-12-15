/**
 * Publishing stats share card assembly.
 *
 * "Share as image" on the publishing stats page paints one year as a tall
 * annual report sheet on the same warm mat as a post's card: cover masthead
 * and year totals, two-half activity calendar with writing rhythm highlights,
 * posts and words by format and by month, and the site's colophon footer with
 * a QR code to the home page. The author's own numbers, so private posts count
 * here as they do on the page: the card shows counts, never a post.
 */

import { renderSVG } from "uqr";
import type {
  PublishingCounts,
  PublishingDay,
  PublishingFormat,
  PublishingMonth,
  PublishingReport,
} from "../services/publishing.js";
import {
  layoutPublishingCalendar,
  type CalendarHalf,
} from "./publishing-calendar.js";
import {
  storagePath,
  toSiteAddress,
  type ShareCardSite,
} from "./share-card.js";
import { buildSiteUrl } from "./url.js";

/** Rhythm highlights derived from the selected year's daily and monthly counts. */
export interface PublishingShareCardHighlights {
  /** Longest run of consecutive days with at least one post (0 if none). */
  longestStreakDays: number;
  /** Month with the most posts (ties broken by words, then earliest); null if none. */
  busiestMonth: PublishingMonth | null;
  /** Day with the most posts (ties broken by words, then earliest); null if none. */
  busiestDay: PublishingDay | null;
  /** Mean words per published post, rounded to the nearest whole word (0 if none). */
  avgWordsPerPost: number;
}

export interface PublishingShareCardView extends PublishingCounts {
  year: number;
  /**
   * Last counted date (`YYYY-MM-DD`) when the year is still in progress, or
   * null once the year is complete (past year or December 31).
   */
  asOfDate: string | null;
  /** Days in the year with at least one post. */
  activeDays: number;
  formats: Record<PublishingFormat, PublishingCounts>;
  /** Every counted month of the year, January first. */
  months: PublishingMonth[];
  /** The whole year; days after today are drawn as empty outlines. */
  calendar: CalendarHalf[];
  highlights: PublishingShareCardHighlights;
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

function buildHighlights(
  report: PublishingReport,
): PublishingShareCardHighlights {
  let longestStreakDays = 0;
  let currentStreak = 0;
  let busiestDay: PublishingDay | null = null;
  for (const day of report.days) {
    if (day.posts > 0) {
      currentStreak += 1;
      if (currentStreak > longestStreakDays) longestStreakDays = currentStreak;
      if (isBetterPeak(day, busiestDay)) busiestDay = day;
    } else {
      currentStreak = 0;
    }
  }

  let busiestMonth: PublishingMonth | null = null;
  for (const month of report.months) {
    if (isBetterPeak(month, busiestMonth)) busiestMonth = month;
  }

  return {
    longestStreakDays,
    busiestMonth,
    busiestDay,
    avgWordsPerPost:
      report.posts > 0 ? Math.round(report.words / report.posts) : 0,
  };
}

/**
 * Build the share card for one year of a publishing report.
 *
 * @param report - The publishing report the page shows
 * @param site - Site name, avatar, and the origin the QR code points at
 * @returns Render-ready card view
 *
 * @example
 * ```ts
 * const card = buildPublishingShareCard(report, site);
 * card.fileName; // "publishing-stats-2026"
 * ```
 */
export function buildPublishingShareCard(
  report: PublishingReport,
  site: ShareCardSite,
): PublishingShareCardView {
  const lastDay = report.days.at(-1)?.date ?? null;
  const asOfDate =
    report.year === report.currentYear &&
    lastDay !== null &&
    lastDay < `${report.year}-12-31`
      ? lastDay
      : null;

  return {
    year: report.year,
    asOfDate,
    posts: report.posts,
    words: report.words,
    activeDays: report.activeDays,
    formats: report.formats,
    months: report.months,
    calendar: layoutPublishingCalendar(report.year, report.days),
    highlights: buildHighlights(report),
    siteName: site.siteName,
    avatarUrl: site.siteAvatar
      ? storagePath(site.siteAvatar, site.sitePathPrefix)
      : null,
    siteAddress: toSiteAddress(site),
    qrSvg: renderSVG(buildSiteUrl(site.siteOrigin, site.sitePathPrefix), {
      ecc: "M",
      border: 2,
    }),
    fileName: `publishing-stats-${report.year}`,
  };
}
