/**
 * Publishing stats: how many posts the author published and how many words
 * they hold, by day, month, format, hour of day, and year, plus reader-listed
 * top collections, shared domains, and quoted authors, in the site's time zone.
 *
 * Reads only posts and their collections, so it works whether traffic stats
 * are on or off. Word counts are stored on each post when it is written
 * (`post.word_count`); a row still without one, from an older version or a
 * snapshot import, is counted from its text the first time a report reads it,
 * and the count is written back.
 */

import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { supportsDrizzleTransaction, type Database } from "../db/index.js";
import type { DatabaseDialect } from "../db/dialect.js";
import { buildEffectiveVisibilityExpr } from "../db/post-visibility.js";
import {
  sqliteSchemaBundle,
  type DatabaseSchema,
} from "../db/schema-bundle.js";
import { extractDomain } from "../lib/url.js";
import { formatDayKey, shiftDayKey } from "../lib/view-counting.js";
import { countPostWords } from "../lib/word-count.js";
import { READER_LISTED_VISIBILITIES } from "../types/constants.js";
import { fromCollectionPath } from "./path.js";

/**
 * The rows of the By format table. Notes split by whether they have a
 * title, the same way the Archive's format filter splits them.
 */
export const PUBLISHING_FORMATS = [
  "titled",
  "untitled",
  "link",
  "quote",
] as const;
export type PublishingFormat = (typeof PUBLISHING_FORMATS)[number];

export type PublishingPeriod = number | "all";

export interface PublishingQuery {
  /** The calendar year to report (clamped to archive years), or `"all"` for all time. */
  year?: PublishingPeriod;
  timeZone: string;
  /** The current Unix time; posts scheduled after it are not counted. */
  at: number;
}

export interface PublishingCounts {
  posts: number;
  words: number;
}

export interface PublishingDay extends PublishingCounts {
  /** `YYYY-MM-DD` in the site's time zone. */
  date: string;
}

export interface PublishingMonth extends PublishingCounts {
  /** `YYYY-MM` in the site's time zone. */
  month: string;
}

export interface PublishingYear extends PublishingCounts {
  year: number;
}

export interface PublishingTopEntry {
  label: string;
  posts: number;
}

export interface PublishingTopCollection {
  id: string;
  title: string;
  slug: string | null;
  posts: number;
}

export interface PublishingReport extends PublishingCounts {
  /** Selected calendar year, or `null` when reporting all time (`year: "all"`). */
  year: number | null;
  firstYear: number;
  currentYear: number;
  /** `YYYY-MM-DD` in the site's time zone: the last day the report counts. */
  today: string;
  /** Days in the selected period with at least one post. */
  activeDays: number;
  /**
   * Every day of `year` up to today (January 1 first) in a single-year report,
   * or every active day across all years (oldest first) in an all-time report.
   */
  days: PublishingDay[];
  formats: Record<PublishingFormat, PublishingCounts>;
  /** Every month of `year` up to this one, January first (empty for all time). */
  months: PublishingMonth[];
  /** Every year from the first post to this one, oldest first. */
  years: PublishingYear[];
  /** Published post count per local hour of day (`0`..`23`) in the selected period. */
  hours: number[];
  /** Most-active collections among reader-listed posts in the selected period (up to 5). */
  topCollections: PublishingTopCollection[];
  /** Most-shared link hostnames among reader-listed link posts in the selected period (up to 5). */
  topDomains: PublishingTopEntry[];
  /** Most-quoted authors among reader-listed quote posts in the selected period (up to 5). */
  topQuoteAuthors: PublishingTopEntry[];
}

export interface PublishingService {
  /**
   * Count published posts and their words for one year, with every year's
   * totals. Replies and private posts count; drafts and scheduled posts do
   * not. Top collections, domains, and quoted authors count only reader-listed
   * posts so private content never leaks into the share card.
   */
  getReport(query: PublishingQuery): Promise<PublishingReport>;
}

// D1 binds at most 100 parameters per statement; an id list stays well under.
const UNCOUNTED_CHUNK = 50;
const TOP_LIST_LIMIT = 5;
const LISTED_VISIBILITIES = new Set<string>(READER_LISTED_VISIBILITIES);

function zero(): PublishingCounts {
  return { posts: 0, words: 0 };
}

function zeroFormats(): Record<PublishingFormat, PublishingCounts> {
  return { titled: zero(), untitled: zero(), link: zero(), quote: zero() };
}

function zeroHours(): number[] {
  return Array.from({ length: 24 }, () => 0);
}

function add(target: PublishingCounts, words: number) {
  target.posts += 1;
  target.words += words;
}

/** Format a Unix timestamp into local `YYYY-MM-DD` and `0..23` hour in one pass. */
function createLocalClock(timeZone: string): (timestamp: number) => {
  day: string;
  year: number;
  hour: number;
} {
  let formatter: Intl.DateTimeFormat | null = null;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      hourCycle: "h23",
    });
  } catch {
    formatter = null;
  }

  return (timestamp: number) => {
    const date = new Date(timestamp * 1000);
    if (!formatter) {
      const iso = date.toISOString();
      const day = iso.slice(0, 10);
      return { day, year: Number(day.slice(0, 4)), hour: date.getUTCHours() };
    }
    let year = "";
    let month = "";
    let dayNum = "";
    let hourNum = 0;
    for (const part of formatter.formatToParts(date)) {
      if (part.type === "year") year = part.value;
      else if (part.type === "month") month = part.value;
      else if (part.type === "day") dayNum = part.value;
      else if (part.type === "hour") hourNum = Number(part.value) % 24;
    }
    const day = `${year}-${month}-${dayNum}`;
    return { day, year: Number(year), hour: hourNum };
  };
}

function normalizeLinkDomain(url: string | null): string | null {
  if (!url) return null;
  const host = extractDomain(url.trim());
  if (!host) return null;
  const normalized = host.toLowerCase().replace(/^www\./, "");
  return normalized.length > 0 ? normalized : null;
}

interface CaseInsensitiveBucket {
  posts: number;
  variants: Map<string, number>;
}

function recordQuoteAuthor(
  buckets: Map<string, CaseInsensitiveBucket>,
  rawTitle: string | null,
) {
  if (!rawTitle) return;
  const display = rawTitle.trim().replace(/\s+/g, " ");
  if (!display) return;
  const key = display.toLowerCase();
  let bucket = buckets.get(key);
  if (!bucket) {
    bucket = { posts: 0, variants: new Map() };
    buckets.set(key, bucket);
  }
  bucket.posts += 1;
  bucket.variants.set(display, (bucket.variants.get(display) ?? 0) + 1);
}

function pickCanonicalLabel(variants: Map<string, number>): string {
  let bestLabel = "";
  let bestCount = -1;
  for (const [label, count] of variants) {
    if (count > bestCount) {
      bestLabel = label;
      bestCount = count;
    }
  }
  return bestLabel;
}

function rankTopEntries(entries: PublishingTopEntry[]): PublishingTopEntry[] {
  return entries
    .filter((entry) => entry.posts > 0)
    .sort(
      (a, b) =>
        b.posts - a.posts ||
        a.label.localeCompare(b.label, "en", { sensitivity: "base" }),
    )
    .slice(0, TOP_LIST_LIMIT);
}

/**
 * @param db - Site database
 * @param siteId - Author's site
 * @param schema - Dialect-specific tables
 * @param dialect - Decides between batched writes and a transaction
 * @returns The publishing stats service
 * @example createPublishingService(db, siteId).getReport({ timeZone: "UTC", at: now() })
 */
export function createPublishingService(
  db: Database,
  siteId: string,
  schema: DatabaseSchema = sqliteSchemaBundle,
  dialect: DatabaseDialect = "sqlite",
): PublishingService {
  const { posts, collections, threadCollections } = schema;

  /** Count posts stored without a word count, store the counts, and return them by id. */
  async function countUncounted(ids: string[]): Promise<Map<string, number>> {
    const counts = new Map<string, number>();
    // Sort ids and query in id order so concurrent Postgres transactions take
    // row locks in the same order instead of deadlocking on the first backfill.
    const sortedIds = [...ids].sort();
    for (let start = 0; start < sortedIds.length; start += UNCOUNTED_CHUNK) {
      const rows = await db
        .select({
          id: posts.id,
          format: posts.format,
          title: posts.title,
          body: posts.body,
          quoteText: posts.quoteText,
          wordCount: posts.wordCount,
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            inArray(posts.id, sortedIds.slice(start, start + UNCOUNTED_CHUNK)),
          ),
        )
        .orderBy(asc(posts.id));
      const toWrite: Array<{ id: string; words: number }> = [];
      for (const row of rows) {
        if (row.wordCount !== null) {
          // A concurrent edit or backfill already wrote a fresh count.
          counts.set(row.id, row.wordCount);
          continue;
        }
        const words = countPostWords(row);
        counts.set(row.id, words);
        toWrite.push({ id: row.id, words });
      }
      if (toWrite.length === 0) continue;
      // Only fill NULL rows so a concurrent edit's fresh word_count is never
      // overwritten by a count derived from the pre-edit body.
      const write = (target: Database, entry: { id: string; words: number }) =>
        target
          .update(posts)
          .set({ wordCount: entry.words })
          .where(
            and(
              eq(posts.siteId, siteId),
              eq(posts.id, entry.id),
              isNull(posts.wordCount),
            ),
          );
      if (supportsDrizzleTransaction(db, dialect)) {
        await db.transaction(async (tx) => {
          for (const entry of toWrite) {
            await write(tx as unknown as Database, entry);
          }
        });
      } else {
        const [first, ...rest] = toWrite.map((entry) => write(db, entry));
        if (first) await db.batch([first, ...rest]);
      }
    }
    return counts;
  }

  return {
    async getReport(query) {
      const { at, timeZone } = query;
      const today = formatDayKey(at, timeZone);
      const currentYear = Number(today.slice(0, 4));
      const toLocal = createLocalClock(timeZone);

      const [rows, collectionLinks] = await Promise.all([
        db
          .select({
            id: posts.id,
            at: posts.publishedAt,
            format: posts.format,
            title: posts.title,
            url: posts.url,
            threadId: posts.threadId,
            words: posts.wordCount,
            effectiveVisibility: sql<
              string | null
            >`${buildEffectiveVisibilityExpr(posts, siteId)}`.as(
              "effective_visibility",
            ),
          })
          .from(posts)
          .where(
            and(
              eq(posts.siteId, siteId),
              eq(posts.status, "published"),
              lte(posts.publishedAt, at),
            ),
          ),
        db
          .select({
            threadId: threadCollections.threadId,
            collectionId: collections.id,
            title: collections.title,
            slug: sql<string | null>`(
              SELECT collection_slug.path
              FROM path_registry AS collection_slug
              WHERE collection_slug.site_id = ${siteId}
                AND collection_slug.collection_id = ${collections.id}
                AND collection_slug.kind = 'slug'
            )`.as("collection_slug"),
          })
          .from(threadCollections)
          .innerJoin(
            collections,
            and(
              eq(collections.id, threadCollections.collectionId),
              eq(collections.siteId, siteId),
            ),
          )
          .where(eq(threadCollections.siteId, siteId)),
      ]);

      const uncounted = await countUncounted(
        rows.filter((row) => row.words === null).map((row) => row.id),
      );

      const collectionsByThread = new Map<
        string,
        Array<{ id: string; title: string; slug: string | null }>
      >();
      for (const link of collectionLinks) {
        const list = collectionsByThread.get(link.threadId) ?? [];
        list.push({
          id: link.collectionId,
          title: link.title,
          slug: link.slug ? fromCollectionPath(link.slug) : null,
        });
        collectionsByThread.set(link.threadId, list);
      }

      const byYear = new Map<number, PublishingCounts>();
      const byDay = new Map<string, PublishingCounts>();
      const formatsByYear = new Map<
        number,
        Record<PublishingFormat, PublishingCounts>
      >();

      interface ResolvedRow {
        year: number;
        hour: number;
        format: (typeof rows)[number]["format"];
        title: string | null;
        url: string | null;
        threadId: string;
        listed: boolean;
      }
      const resolvedRows: ResolvedRow[] = [];

      for (const row of rows) {
        if (row.at === null) continue;
        const words = row.words ?? uncounted.get(row.id) ?? 0;
        const { day, year, hour } = toLocal(row.at);
        const yearCounts = byYear.get(year) ?? zero();
        add(yearCounts, words);
        byYear.set(year, yearCounts);
        const dayCounts = byDay.get(day) ?? zero();
        add(dayCounts, words);
        byDay.set(day, dayCounts);
        const formats = formatsByYear.get(year) ?? zeroFormats();
        const hasTitle = row.title !== null && row.title !== "";
        const key: PublishingFormat =
          row.format === "note"
            ? hasTitle
              ? "titled"
              : "untitled"
            : row.format;
        add(formats[key], words);
        formatsByYear.set(year, formats);

        resolvedRows.push({
          year,
          hour,
          format: row.format,
          title: row.title,
          url: row.url,
          threadId: row.threadId,
          listed:
            row.effectiveVisibility !== null &&
            LISTED_VISIBILITIES.has(row.effectiveVisibility),
        });
      }

      const firstYear = Math.min(currentYear, ...byYear.keys());
      const years: PublishingYear[] = [];
      for (let y = firstYear; y <= currentYear; y++) {
        years.push({ year: y, ...(byYear.get(y) ?? zero()) });
      }

      const selectedYear =
        query.year === "all"
          ? null
          : Math.max(
              firstYear,
              Math.min(query.year ?? currentYear, currentYear),
            );

      const hours = zeroHours();
      const domainCounts = new Map<string, number>();
      const quoteAuthorBuckets = new Map<string, CaseInsensitiveBucket>();
      const collectionCounts = new Map<string, PublishingTopCollection>();

      for (const row of resolvedRows) {
        if (selectedYear !== null && row.year !== selectedYear) continue;
        hours[row.hour] = (hours[row.hour] ?? 0) + 1;
        if (!row.listed) continue;

        if (row.format === "link") {
          const domain = normalizeLinkDomain(row.url);
          if (domain) {
            domainCounts.set(domain, (domainCounts.get(domain) ?? 0) + 1);
          }
        } else if (row.format === "quote") {
          recordQuoteAuthor(quoteAuthorBuckets, row.title);
        }

        const threadCols = collectionsByThread.get(row.threadId);
        if (threadCols) {
          for (const col of threadCols) {
            const existing = collectionCounts.get(col.id);
            if (existing) {
              existing.posts += 1;
            } else {
              collectionCounts.set(col.id, { ...col, posts: 1 });
            }
          }
        }
      }

      const topDomains = rankTopEntries(
        [...domainCounts.entries()].map(([label, posts]) => ({ label, posts })),
      );
      const topQuoteAuthors = rankTopEntries(
        [...quoteAuthorBuckets.values()].map((bucket) => ({
          label: pickCanonicalLabel(bucket.variants),
          posts: bucket.posts,
        })),
      );
      const topCollections = [...collectionCounts.values()]
        .filter((entry) => entry.posts > 0)
        .sort(
          (a, b) =>
            b.posts - a.posts ||
            a.title.localeCompare(b.title, "en", { sensitivity: "base" }),
        )
        .slice(0, TOP_LIST_LIMIT);

      if (selectedYear === null) {
        const totals = zero();
        const allFormats = zeroFormats();
        for (const [y, counts] of byYear) {
          totals.posts += counts.posts;
          totals.words += counts.words;
          const fmts = formatsByYear.get(y);
          if (fmts) {
            for (const key of PUBLISHING_FORMATS) {
              allFormats[key].posts += fmts[key].posts;
              allFormats[key].words += fmts[key].words;
            }
          }
        }
        const activeDaysList: PublishingDay[] = [...byDay.entries()]
          .filter(([, counts]) => counts.posts > 0)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([date, counts]) => ({ date, ...counts }));
        return {
          ...totals,
          year: null,
          firstYear,
          currentYear,
          today,
          activeDays: activeDaysList.length,
          days: activeDaysList,
          formats: allFormats,
          months: [],
          years,
          hours,
          topCollections,
          topDomains,
          topQuoteAuthors,
        };
      }

      const year = selectedYear;
      const last = year === currentYear ? today : `${year}-12-31`;
      const days: PublishingDay[] = [];
      const months: PublishingMonth[] = [];
      let activeDays = 0;
      for (
        let date = `${year}-01-01`;
        date <= last;
        date = shiftDayKey(date, 1)
      ) {
        const counts = byDay.get(date) ?? zero();
        days.push({ date, ...counts });
        if (counts.posts > 0) activeDays += 1;
        const month = date.slice(0, 7);
        let row = months.at(-1);
        if (row?.month !== month) {
          row = { month, ...zero() };
          months.push(row);
        }
        row.posts += counts.posts;
        row.words += counts.words;
      }
      return {
        ...(byYear.get(year) ?? zero()),
        year,
        firstYear,
        currentYear,
        today,
        activeDays,
        days,
        formats: formatsByYear.get(year) ?? zeroFormats(),
        months,
        years,
        hours,
        topCollections,
        topDomains,
        topQuoteAuthors,
      };
    },
  };
}
