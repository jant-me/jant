/**
 * Publishing stats share card assembly.
 *
 * "Share as image" on the publishing stats page paints one year: its
 * totals, its calendar, and its posts by format, mounted on the same paper
 * and mat as a post's card and signed the same way, with the site's name,
 * its address, and a QR code for its home page. The author's own numbers,
 * so private posts count here as they do on the page: the card shows
 * counts, never a post.
 */

import { renderSVG } from "uqr";
import type {
  PublishingCounts,
  PublishingFormat,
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

export interface PublishingShareCardView extends PublishingCounts {
  year: number;
  /** Days in the year with at least one post. */
  activeDays: number;
  formats: Record<PublishingFormat, PublishingCounts>;
  /** The whole year; days after today are drawn empty. */
  calendar: CalendarHalf[];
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
  return {
    year: report.year,
    posts: report.posts,
    words: report.words,
    activeDays: report.activeDays,
    formats: report.formats,
    calendar: layoutPublishingCalendar(report.year, report.days),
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
