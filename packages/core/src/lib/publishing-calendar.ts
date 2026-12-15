/**
 * The publishing calendar's layout, shared by the stats page and its share
 * card: a year of days in two halves, January to June and July to December,
 * each one column per week with Monday on top. Halves keep each day large
 * enough to see on a phone and on a 540 px card.
 */

const DAY_MS = 86_400_000;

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
   * How strongly the day is filled, as a CSS percentage: 0 without posts,
   * 25 to 100 with, scaled to the year's busiest day.
   */
  intensity: number;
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
 * first.cells[0]; // { date: "2026-01-01", row: 4, column: 1, ... }
 * ```
 */
export function layoutPublishingCalendar(
  year: number,
  days: readonly CalendarDayCounts[],
): CalendarHalf[] {
  const byDate = new Map(days.map((day) => [day.date, day]));
  const peak = Math.max(1, ...days.map((day) => day.posts));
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
        intensity: posts > 0 ? 25 + (75 * posts) / peak : 0,
        counted: day !== undefined,
      };
    });
    return { columns, months, cells };
  });
}
