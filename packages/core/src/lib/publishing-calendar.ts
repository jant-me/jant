/**
 * The publishing calendar's layout, shared by the stats page and its share
 * card: a year of days in two halves, January to June and July to December,
 * each one column per week with Monday on top. Halves keep each day large
 * enough to see on a phone and on a 540 px card.
 */

const DAY_MS = 86_400_000;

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
  /** Grid column, from 1: the week of the half the day falls in. */
  column: number;
  /**
   * Discrete heat level: 0 without posts, 1 to 4 with, split by percentiles
   * of active days so one outlier day cannot flatten the rest of the year.
   */
  level: CalendarLevel;
  /** False for a day the report has not reached yet, later this year. */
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

export interface CalendarHalf {
  /** Weeks the half spans. */
  columns: number;
  months: CalendarMonth[];
  /** Every day of the half, in date order. */
  cells: CalendarCell[];
}

function dateKey(at: number): string {
  return new Date(at).toISOString().slice(0, 10);
}

/** Monday-first weekday of a UTC timestamp, 0 to 6. */
function weekday(at: number): number {
  return (new Date(at).getUTCDay() + 6) % 7;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Build a 0–4 heat classifier from the year's active days.
 *
 * Uses active-day percentiles clamped to strictly increasing distinct values
 * so a single spike day (for example, a bulk import) does not compress every
 * normal writing day into level 1.
 */
function buildLevelClassifier(
  days: readonly CalendarDayCounts[],
): (posts: number) => CalendarLevel {
  const active = days
    .map((day) => day.posts)
    .filter((posts) => posts > 0)
    .sort((a, b) => a - b);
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
): CalendarHalf[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const levelOf = buildLevelClassifier(days);
  return [0, 6].map((firstMonth) => {
    const start = Date.UTC(year, firstMonth, 1);
    const length = (Date.UTC(year, firstMonth + 6, 1) - start) / DAY_MS;
    const offset = weekday(start);
    const columns = Math.ceil((offset + length) / 7);
    const columnOf = (at: number) =>
      Math.floor((offset + (at - start) / DAY_MS) / 7) + 1;
    const starts = Array.from({ length: 6 }, (_, month) =>
      Date.UTC(year, firstMonth + month, 1),
    );
    const months = starts.map((at, month) => {
      const next = starts[month + 1];
      return {
        date: new Date(at),
        columnStart: columnOf(at),
        columnEnd: next === undefined ? columns + 1 : columnOf(next),
      };
    });
    const cells = Array.from({ length }, (_, index) => {
      const at = start + index * DAY_MS;
      const date = dateKey(at);
      const day = byDate.get(date);
      const posts = day?.posts ?? 0;
      return {
        date,
        posts,
        words: day?.words ?? 0,
        row: weekday(at) + 1,
        column: columnOf(at),
        level: day !== undefined ? levelOf(posts) : 0,
        counted: day !== undefined,
      };
    });
    return { columns, months, cells };
  });
}
