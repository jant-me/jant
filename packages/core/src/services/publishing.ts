import { and, asc, eq, gte, lt, lte, sql } from "drizzle-orm";
import type { Database } from "../db/index.js";
import type { DatabaseSchema } from "../db/schema-bundle.js";
import { extractBodyText } from "../lib/summary.js";
import { startOfMonthIn } from "../lib/time.js";
import { formatDayKey, shiftDayKey } from "../lib/view-counting.js";

export interface PublishingQuery {
  format: "all" | "note" | "titled" | "untitled" | "link" | "quote";
  period: "day" | "week" | "month" | "year";
  year?: number;
  timeZone: string;
  at: number;
}

interface Counts {
  posts: number;
  words: number;
}
interface Period extends Counts {
  start: string;
  end: string;
}
export interface PublishingReport extends Counts {
  year: number;
  firstYear: number;
  currentYear: number;
  activeDays: number;
  calendar: Period[];
  rows: Period[];
}

// Count individual CJK characters, keeping other words and numbers together.
function wordCount(text: string): number {
  return (
    text.match(
      /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|(?:(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])[\p{L}\p{M}\p{N}])+/gu,
    )?.length ?? 0
  );
}

/**
 * Aggregate published posts in site-local calendar time, independently of view tracking.
 * @param db - Site database
 * @param posts - Dialect-specific post table
 * @param siteId - Author's site
 * @param query - Selected format, calendar and clock
 * @returns Totals and newest-first intervals, with weeks clipped to the selected year
 * @example await readPublishing(db, schema.posts, siteId, query)
 */
export async function readPublishing(
  db: Database,
  posts: DatabaseSchema["posts"],
  siteId: string,
  query: PublishingQuery,
): Promise<PublishingReport> {
  const { format, period, at, timeZone } = query;
  const today = formatDayKey(at, timeZone);
  const currentYear = Number(today.slice(0, 4));
  const published = and(
    eq(posts.siteId, siteId),
    eq(posts.status, "published"),
    lte(posts.publishedAt, at),
  );
  const [earliest] = await db
    .select({ at: posts.publishedAt })
    .from(posts)
    .where(published)
    .orderBy(asc(posts.publishedAt))
    .limit(1);
  const firstYear = Number(
    formatDayKey(earliest?.at ?? at, timeZone).slice(0, 4),
  );
  const year = Math.max(
    firstYear,
    Math.min(query.year ?? currentYear, currentYear),
  );
  const byYear = period === "year";
  const conditions = and(
    published,
    byYear
      ? undefined
      : gte(posts.publishedAt, startOfMonthIn(year, 1, timeZone)),
    byYear
      ? undefined
      : lt(posts.publishedAt, startOfMonthIn(year + 1, 1, timeZone)),
    format === "all"
      ? undefined
      : eq(
          posts.format,
          format === "titled" || format === "untitled" ? "note" : format,
        ),
    format === "titled" ? sql`coalesce(${posts.title}, '') <> ''` : undefined,
    format === "untitled" ? sql`coalesce(${posts.title}, '') = ''` : undefined,
  );
  const days = new Map<string, Counts>();
  const total = { posts: 0, words: 0 };
  // Bound memory when an author opens the entire archive.
  const batchSize = 250;
  for (let offset = 0; ; offset += batchSize) {
    const batch = await db
      .select({
        at: posts.publishedAt,
        title: posts.title,
        body: posts.body,
        quote: posts.quoteText,
      })
      .from(posts)
      .where(conditions)
      .orderBy(asc(posts.publishedAt), asc(posts.id))
      .limit(batchSize)
      .offset(offset);
    for (const post of batch) {
      if (post.at === null) continue;
      const day = formatDayKey(post.at, timeZone);
      const counts = days.get(day) ?? { posts: 0, words: 0 };
      const words = wordCount(
        [post.title, post.body && extractBodyText(post.body), post.quote].join(
          " ",
        ),
      );
      counts.posts++;
      counts.words += words;
      days.set(day, counts);
      total.posts++;
      total.words += words;
    }
    if (batch.length < batchSize) break;
  }
  const calendar: Period[] = [];
  const rows: Period[] = [];
  if (byYear) {
    for (let y = firstYear; y <= currentYear; y++)
      rows.push({ start: String(y), end: String(y), posts: 0, words: 0 });
    for (const [day, counts] of days) {
      const row = rows[Number(day.slice(0, 4)) - firstYear];
      if (row) {
        row.posts += counts.posts;
        row.words += counts.words;
      }
    }
  } else {
    const last = year === currentYear ? today : `${year}-12-31`;
    for (let day = `${year}-01-01`; day <= last; day = shiftDayKey(day, 1)) {
      const counts = days.get(day) ?? { posts: 0, words: 0 };
      calendar.push({ start: day, end: day, ...counts });
      const previous = rows.at(-1);
      const begins =
        period === "day" ||
        (period === "week"
          ? new Date(day).getUTCDay() === 1
          : day.endsWith("-01"));
      if (!previous || begins) rows.push({ start: day, end: day, ...counts });
      else {
        previous.end = day;
        previous.posts += counts.posts;
        previous.words += counts.words;
      }
    }
  }
  return {
    ...total,
    year,
    firstYear,
    currentYear,
    activeDays: days.size,
    calendar,
    rows: rows.reverse(),
  };
}
