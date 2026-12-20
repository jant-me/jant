/**
 * The publishing heatmap's layout, shared by the stats page and its share
 * card. Three shapes, picked by what the report covers:
 *
 * - One year: the year's days in two halves, January to June and July to
 *   December, each one column per week with Monday on top. Halves keep each
 *   day large enough to see on a phone and on a 540 px card.
 * - All time, first post at most a year ago: the same day grid, drawn
 *   without a break from the first post's month to this month, so a blog
 *   started last November is not cut at December 31.
 * - All time, longer: one row per year and one column per month, with the
 *   year's total, since several years of days would be too small to read.
 *
 * Days and months the report does not cover — after today, or before the
 * first post in all-time layouts — come back `counted: false`, so they are
 * drawn as not counted rather than as a period without posts.
 */

const DAY_MS = 86_400_000;

/** The weeks of the longest half year; a day grid is never drawn narrower. */
const HALF_YEAR_WEEKS = 27;

/** The most months one day segment holds before the span is split in two. */
const SEGMENT_MONTHS = 6;

/**
 * The longest all-time span, in days from the first post to today, that is
 * still drawn day by day; past it the heatmap counts months.
 */
export const DAY_HEATMAP_MAX_SPAN_DAYS = 365;

/** Discrete heat level for one day: 0 (no posts) through 4 (busiest days). */
export type CalendarLevel = 0 | 1 | 2 | 3 | 4;

/** One counted day, as the publishing report lists it. */
export interface CalendarDayCounts {
  /** `YYYY-MM-DD`. */
  date: string;
  posts: number;
  words: number;
}

export interface CalendarCell extends CalendarDayCounts {
  /** Grid row, from 1: Monday is 1, Sunday 7. */
  row: number;
  /** Grid column, from 1: the week of the segment the day falls in. */
  column: number;
  /**
   * Discrete heat level: 0 without posts, 1 to 4 with, split by percentiles
   * of active days so one outlier day cannot flatten the rest of the period.
   */
  level: CalendarLevel;
  /** False for a day the report does not cover: after today, or before the first post. */
  counted: boolean;
}

export interface CalendarMonth {
  /** Midnight UTC on the month's first day, for formatting its name. */
  date: Date;
  /** First grid column of the label: the week holding the 1st. */
  columnStart: number;
  /** Grid column the label ends before: where the next month starts. */
  columnEnd: number;
}

/** A run of whole months drawn as one day grid. */
export interface CalendarSegment {
  /**
   * Grid columns to draw. The weeks the segment spans, or more for a short
   * all-time span, so its days stay the size of a year's.
   */
  columns: number;
  months: CalendarMonth[];
  /** Every day of the segment's months, in date order. */
  cells: CalendarCell[];
}

/** One month of the year × month matrix. */
export interface CalendarMonthCell {
  /** `YYYY-MM`. */
  month: string;
  /** Midnight UTC on the month's first day, for formatting its name. */
  date: Date;
  posts: number;
  words: number;
  /** Discrete heat level, split by percentiles of active months. */
  level: CalendarLevel;
  /** False for a month before the first post's or after this one. */
  counted: boolean;
}

/** One year of the year × month matrix: always twelve months, January first. */
export interface CalendarYearRow {
  year: number;
  /** Posts in the year's counted months. */
  posts: number;
  months: CalendarMonthCell[];
}

/**
 * What the publishing heatmap draws: one year of days, an all-time span of
 * days, or all time as years × months.
 */
export type PublishingHeatmap =
  | { kind: "year"; segments: CalendarSegment[] }
  | { kind: "span"; segments: CalendarSegment[] }
  | { kind: "months"; rows: CalendarYearRow[] };

/** The parts of a publishing report the heatmap reads. */
export interface PublishingHeatmapSource {
  /** Selected year, or `null` for all time. */
  year: number | null;
  /** The year's days, or all time's active days, oldest first. */
  days: readonly CalendarDayCounts[];
  /** `YYYY-MM-DD`: the last day the report counts. */
  today: string;
}

interface CellCounts {
  posts: number;
  words: number;
  level: CalendarLevel;
  counted: boolean;
}

function dateKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

function parseDay(day: string): number {
  const [year, month, date] = day.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1);
}

/** Monday-first weekday of a UTC timestamp, 0 to 6. */
function weekday(at: number): number {
  return (new Date(at).getUTCDay() + 6) % 7;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Build a 0–4 heat classifier from a period's post counts.
 *
 * Uses active percentiles clamped to strictly increasing distinct values so
 * a single spike (for example, a bulk import) does not compress every normal
 * day or month into level 1.
 */
function buildLevelClassifier(
  counts: readonly number[],
): (posts: number) => CalendarLevel {
  const active = counts.filter((posts) => posts > 0).sort((a, b) => a - b);
  if (active.length === 0) return () => 0;

  const unique = [...new Set(active)];
  if (unique.length === 1) {
    return (posts) => (posts > 0 ? 3 : 0);
  }
  if (unique.length === 2) {
    const low = unique[0] ?? 1;
    return (posts) => (posts <= 0 ? 0 : posts <= low ? 2 : 4);
  }
  if (unique.length === 3) {
    const first = unique[0] ?? 1;
    const second = unique[1] ?? 2;
    return (posts) =>
      posts <= 0 ? 0 : posts <= first ? 1 : posts <= second ? 3 : 4;
  }

  const lastActive = active.length - 1;
  const uLast = unique.length - 1;
  const indexAt = (percentile: number): number => {
    const value = active[Math.floor(lastActive * percentile)] ?? 1;
    return Math.max(0, unique.indexOf(value));
  };

  const i1 = clamp(indexAt(0.35), 0, uLast - 3);
  const i2 = clamp(indexAt(0.68), i1 + 1, uLast - 2);
  const i3 = clamp(indexAt(0.88), i2 + 1, uLast - 1);
  const t1 = unique[i1] ?? 1;
  const t2 = unique[i2] ?? 2;
  const t3 = unique[i3] ?? 3;

  return (posts) => {
    if (posts <= 0) return 0;
    if (posts <= t1) return 1;
    if (posts <= t2) return 2;
    if (posts <= t3) return 3;
    return 4;
  };
}

/**
 * Lay out whole months as one day grid.
 *
 * @param year - Year of the first month
 * @param firstMonth - Zero-based month; past 11 runs into the next year
 * @param monthCount - Months in the segment
 * @param minColumns - Fewest grid columns to draw
 * @param cellOf - Counts and level of one day
 */
function layoutSegment(
  year: number,
  firstMonth: number,
  monthCount: number,
  minColumns: number,
  cellOf: (date: string) => CellCounts,
): CalendarSegment {
  const start = Date.UTC(year, firstMonth, 1);
  const length = (Date.UTC(year, firstMonth + monthCount, 1) - start) / DAY_MS;
  const offset = weekday(start);
  const weeks = Math.ceil((offset + length) / 7);
  const columnOf = (at: number) =>
    Math.floor((offset + (at - start) / DAY_MS) / 7) + 1;
  const starts = Array.from({ length: monthCount }, (_, month) =>
    Date.UTC(year, firstMonth + month, 1),
  );
  const months = starts.map((at, month) => {
    const next = starts[month + 1];
    return {
      date: new Date(at),
      columnStart: columnOf(at),
      columnEnd: next === undefined ? weeks + 1 : columnOf(next),
    };
  });
  const cells = Array.from({ length }, (_, index) => {
    const at = start + index * DAY_MS;
    const date = dateKey(at);
    return {
      date,
      ...cellOf(date),
      row: weekday(at) + 1,
      column: columnOf(at),
    };
  });
  return { columns: Math.max(weeks, minColumns), months, cells };
}

/**
 * Lay out a year of days as the publishing calendar draws it.
 *
 * @param year - Calendar year
 * @param days - The report's days, January 1 first; days it does not list
 *   (after today) come back with `counted: false`
 * @returns The two halves of the year, January to June first
 *
 * @example
 * ```ts
 * const [first] = layoutPublishingCalendar(2026, report.days);
 * first.cells[0]; // { date: "2026-01-01", row: 4, column: 1, level: 2, ... }
 * ```
 */
export function layoutPublishingCalendar(
  year: number,
  days: readonly CalendarDayCounts[],
): CalendarSegment[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const levelOf = buildLevelClassifier(days.map((day) => day.posts));
  return [0, SEGMENT_MONTHS].map((firstMonth) =>
    layoutSegment(year, firstMonth, SEGMENT_MONTHS, 0, (date) => {
      const day = byDate.get(date);
      const posts = day?.posts ?? 0;
      return {
        posts,
        words: day?.words ?? 0,
        level: day !== undefined ? levelOf(posts) : 0,
        counted: day !== undefined,
      };
    }),
  );
}

/**
 * Lay out every day from the first post's month to today's month as one or
 * two day grids, across a year boundary without a break.
 *
 * Up to six months make one segment; more are split in two, the earlier
 * half taking the odd month. Every segment draws at least a half year's
 * columns, so a short span keeps the day size of a full year.
 *
 * @param first - `YYYY-MM-DD` of the first post
 * @param today - `YYYY-MM-DD` of the last counted day
 * @param days - Days with posts; days not listed between `first` and
 *   `today` count as days without posts
 * @returns The span's segments, oldest first
 *
 * @example
 * ```ts
 * const segments = layoutPublishingSpan("2025-11-20", "2026-03-04", days);
 * segments[0].months.length; // 5: November to March
 * ```
 */
export function layoutPublishingSpan(
  first: string,
  today: string,
  days: readonly CalendarDayCounts[],
): CalendarSegment[] {
  const last = today < first ? first : today;
  const firstYear = Number(first.slice(0, 4));
  const firstMonth = Number(first.slice(5, 7)) - 1;
  const monthCount =
    (Number(last.slice(0, 4)) - firstYear) * 12 +
    Number(last.slice(5, 7)) -
    1 -
    firstMonth +
    1;
  const inSpan = days.filter((day) => day.date >= first && day.date <= last);
  const byDate = new Map(inSpan.map((day) => [day.date, day]));
  const levelOf = buildLevelClassifier(inSpan.map((day) => day.posts));
  const pieces =
    monthCount <= SEGMENT_MONTHS
      ? 1
      : Math.ceil(monthCount / (SEGMENT_MONTHS + 1));
  const segments: CalendarSegment[] = [];
  let month = firstMonth;
  for (let piece = 0; piece < pieces; piece += 1) {
    const count =
      Math.floor(monthCount / pieces) + (piece < monthCount % pieces ? 1 : 0);
    segments.push(
      layoutSegment(firstYear, month, count, HALF_YEAR_WEEKS, (date) => {
        const counted = date >= first && date <= last;
        const day = counted ? byDate.get(date) : undefined;
        const posts = day?.posts ?? 0;
        return {
          posts,
          words: day?.words ?? 0,
          level: counted ? levelOf(posts) : 0,
          counted,
        };
      }),
    );
    month += count;
  }
  return segments;
}

/**
 * Lay out all time as one row per year and one column per month.
 *
 * @param first - `YYYY-MM-DD` of the first post
 * @param today - `YYYY-MM-DD` of the last counted day
 * @param days - Days with posts, summed into their months
 * @returns A row per year from the first post's to today's, oldest first;
 *   months before the first post's or after today's are not counted
 *
 * @example
 * ```ts
 * const rows = layoutPublishingMonths("2023-05-02", "2026-03-04", days);
 * rows.length; // 4: 2023 to 2026
 * rows[0].months[3].counted; // false: April 2023 is before the first post
 * ```
 */
export function layoutPublishingMonths(
  first: string,
  today: string,
  days: readonly CalendarDayCounts[],
): CalendarYearRow[] {
  const last = today < first ? first : today;
  const firstMonth = first.slice(0, 7);
  const lastMonth = last.slice(0, 7);
  const byMonth = new Map<string, { posts: number; words: number }>();
  for (const day of days) {
    const month = day.date.slice(0, 7);
    if (month < firstMonth || month > lastMonth) continue;
    const counts = byMonth.get(month) ?? { posts: 0, words: 0 };
    counts.posts += day.posts;
    counts.words += day.words;
    byMonth.set(month, counts);
  }
  const levelOf = buildLevelClassifier(
    [...byMonth.values()].map((counts) => counts.posts),
  );
  const rows: CalendarYearRow[] = [];
  for (
    let year = Number(first.slice(0, 4));
    year <= Number(last.slice(0, 4));
    year += 1
  ) {
    const months = Array.from({ length: 12 }, (_, index) => {
      const month = `${year}-${String(index + 1).padStart(2, "0")}`;
      const counted = month >= firstMonth && month <= lastMonth;
      const counts = counted ? byMonth.get(month) : undefined;
      const posts = counts?.posts ?? 0;
      return {
        month,
        date: new Date(Date.UTC(year, index, 1)),
        posts,
        words: counts?.words ?? 0,
        level: counted ? levelOf(posts) : 0,
        counted,
      };
    });
    rows.push({
      year,
      posts: months.reduce((sum, month) => sum + month.posts, 0),
      months,
    });
  }
  return rows;
}

/**
 * Pick and lay out the heatmap a publishing report shows: the selected year's
 * days; for all time, every day since the first post when that is at most
 * {@link DAY_HEATMAP_MAX_SPAN_DAYS} days ago, else years × months.
 *
 * @param report - Selected year, its days, and today
 * @returns The heatmap, or `null` for an all-time report without posts
 *
 * @example
 * ```ts
 * layoutPublishingHeatmap({ year: null, days, today: "2026-03-04" })?.kind;
 * // "span" when the first post is from 2025-11-20
 * ```
 */
export function layoutPublishingHeatmap(
  report: PublishingHeatmapSource,
): PublishingHeatmap | null {
  if (report.year !== null) {
    return {
      kind: "year",
      segments: layoutPublishingCalendar(report.year, report.days),
    };
  }
  const first = report.days.find((day) => day.posts > 0)?.date;
  if (first === undefined) return null;
  const span = (parseDay(report.today) - parseDay(first)) / DAY_MS;
  return span <= DAY_HEATMAP_MAX_SPAN_DAYS
    ? {
        kind: "span",
        segments: layoutPublishingSpan(first, report.today, report.days),
      }
    : {
        kind: "months",
        rows: layoutPublishingMonths(first, report.today, report.days),
      };
}
