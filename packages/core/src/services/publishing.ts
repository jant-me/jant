/**
 * Publishing stats: how many posts the author published and how many words
 * they hold, by day, month, format, and year, in the site's time zone.
 *
 * Reads only posts, so it works whether traffic stats are on or off. Word
 * counts are stored on each post when it is written (`post.word_count`); a
 * row still without one, from an older version or a snapshot import, is
 * counted from its text the first time a report reads it, and the count is
 * written back.
 */

import { and, asc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { supportsDrizzleTransaction, type Database } from "../db/index.js";
import type { DatabaseDialect } from "../db/dialect.js";
import {
  sqliteSchemaBundle,
  type DatabaseSchema,
} from "../db/schema-bundle.js";
import { formatDayKey, shiftDayKey } from "../lib/view-counting.js";
import { countPostWords } from "../lib/word-count.js";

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

export interface PublishingReport extends PublishingCounts {
  /** Selected calendar year, or `null` when reporting all time (`year: "all"`). */
  year: number | null;
  firstYear: number;
  currentYear: number;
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
}

export interface PublishingService {
  /**
   * Count published posts and their words for one year, with every year's
   * totals. Replies and private posts count; drafts and scheduled posts do
   * not.
   */
  getReport(query: PublishingQuery): Promise<PublishingReport>;
}

// D1 binds at most 100 parameters per statement; an id list stays well under.
const UNCOUNTED_CHUNK = 50;

function zero(): PublishingCounts {
  return { posts: 0, words: 0 };
}

function zeroFormats(): Record<PublishingFormat, PublishingCounts> {
  return { titled: zero(), untitled: zero(), link: zero(), quote: zero() };
}

function add(target: PublishingCounts, words: number) {
  target.posts += 1;
  target.words += words;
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
  const { posts } = schema;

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

      const rows = await db
        .select({
          id: posts.id,
          at: posts.publishedAt,
          format: posts.format,
          titled: sql<number>`case when ${posts.title} is not null and ${posts.title} <> '' then 1 else 0 end`,
          words: posts.wordCount,
        })
        .from(posts)
        .where(
          and(
            eq(posts.siteId, siteId),
            eq(posts.status, "published"),
            lte(posts.publishedAt, at),
          ),
        );
      const uncounted = await countUncounted(
        rows.filter((row) => row.words === null).map((row) => row.id),
      );

      const byYear = new Map<number, PublishingCounts>();
      const byDay = new Map<string, PublishingCounts>();
      const formatsByYear = new Map<
        number,
        Record<PublishingFormat, PublishingCounts>
      >();
      for (const row of rows) {
        if (row.at === null) continue;
        const words = row.words ?? uncounted.get(row.id) ?? 0;
        const day = formatDayKey(row.at, timeZone);
        const year = Number(day.slice(0, 4));
        const yearCounts = byYear.get(year) ?? zero();
        add(yearCounts, words);
        byYear.set(year, yearCounts);
        const dayCounts = byDay.get(day) ?? zero();
        add(dayCounts, words);
        byDay.set(day, dayCounts);
        const formats = formatsByYear.get(year) ?? zeroFormats();
        const key: PublishingFormat =
          row.format === "note"
            ? Number(row.titled) === 1
              ? "titled"
              : "untitled"
            : row.format;
        add(formats[key], words);
        formatsByYear.set(year, formats);
      }

      const firstYear = Math.min(currentYear, ...byYear.keys());
      const years: PublishingYear[] = [];
      for (let y = firstYear; y <= currentYear; y++) {
        years.push({ year: y, ...(byYear.get(y) ?? zero()) });
      }

      if (query.year === "all") {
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
          activeDays: activeDaysList.length,
          days: activeDaysList,
          formats: allFormats,
          months: [],
          years,
        };
      }

      const year = Math.max(
        firstYear,
        Math.min(query.year ?? currentYear, currentYear),
      );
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
        activeDays,
        days,
        formats: formatsByYear.get(year) ?? zeroFormats(),
        months,
        years,
      };
    },
  };
}
