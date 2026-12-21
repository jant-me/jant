import { describe, expect, it } from "vitest";
import {
  layoutPublishingCalendar,
  layoutPublishingHeatmap,
  layoutPublishingYears,
} from "../publishing-calendar.js";

describe("layoutPublishingCalendar", () => {
  it("splits a regular year into two Monday-first halves with month spans", () => {
    // 2025-01-01 is a Wednesday (row 3); 2025-07-01 is a Tuesday (row 2).
    const halves = layoutPublishingCalendar(2025, [
      { date: "2025-01-01", posts: 1, words: 10 },
      { date: "2025-07-01", posts: 2, words: 20 },
    ]);

    expect(halves).toHaveLength(2);
    const [first, second] = halves;
    expect(first?.cells).toHaveLength(181);
    expect(second?.cells).toHaveLength(184);

    expect(first?.cells[0]).toMatchObject({
      date: "2025-01-01",
      row: 3,
      column: 1,
      counted: true,
    });
    expect(first?.cells.at(-1)).toMatchObject({
      date: "2025-06-30",
      row: 1,
      column: first?.columns,
      counted: false,
    });

    expect(second?.cells[0]).toMatchObject({
      date: "2025-07-01",
      row: 2,
      column: 1,
      counted: true,
    });
    expect(second?.cells.at(-1)).toMatchObject({
      date: "2025-12-31",
      row: 3,
      column: second?.columns,
      counted: false,
    });

    expect(first?.months).toHaveLength(6);
    expect(first?.months[0]).toMatchObject({ columnStart: 1 });
    expect(first?.months.at(-1)).toMatchObject({
      columnEnd: (first?.columns ?? 0) + 1,
    });
    for (let index = 0; index < 5; index += 1) {
      expect(first?.months[index]?.columnEnd).toBe(
        first?.months[index + 1]?.columnStart,
      );
      expect(second?.months[index]?.columnEnd).toBe(
        second?.months[index + 1]?.columnStart,
      );
    }
  });

  it("includes February 29 in a leap year", () => {
    const [first, second] = layoutPublishingCalendar(2024, [
      { date: "2024-02-29", posts: 1, words: 3 },
    ]);

    expect(first?.cells).toHaveLength(182);
    expect(second?.cells).toHaveLength(184);
    const leapDay = first?.cells.find((cell) => cell.date === "2024-02-29");
    // 2024-02-29 is a Thursday (row 4); sole active count gets level 3.
    expect(leapDay).toMatchObject({
      date: "2024-02-29",
      row: 4,
      posts: 1,
      words: 3,
      level: 3,
      counted: true,
    });
  });

  it("buckets active days into 4 discrete levels without letting one outlier flatten the year", () => {
    // 10 quiet days (1 post), 6 moderate days (2 posts), 3 busy days (4 posts),
    // and one massive 43-post import spike.
    const days = [
      { date: "2026-01-01", posts: 0, words: 0 },
      ...Array.from({ length: 10 }, (_, i) => ({
        date: `2026-01-${String(i + 2).padStart(2, "0")}`,
        posts: 1,
        words: 10,
      })),
      ...Array.from({ length: 6 }, (_, i) => ({
        date: `2026-01-${String(i + 12).padStart(2, "0")}`,
        posts: 2,
        words: 20,
      })),
      ...Array.from({ length: 3 }, (_, i) => ({
        date: `2026-01-${String(i + 18).padStart(2, "0")}`,
        posts: 4,
        words: 40,
      })),
      { date: "2026-01-21", posts: 43, words: 430 },
    ];
    const [first] = layoutPublishingCalendar(2026, days);
    const byDate = new Map(first?.cells.map((cell) => [cell.date, cell]));

    expect(byDate.get("2026-01-01")).toMatchObject({ level: 0, counted: true });
    expect(byDate.get("2026-01-02")).toMatchObject({ level: 1, counted: true });
    expect(byDate.get("2026-01-12")).toMatchObject({ level: 2, counted: true });
    expect(byDate.get("2026-01-18")).toMatchObject({ level: 3, counted: true });
    expect(byDate.get("2026-01-21")).toMatchObject({ level: 4, counted: true });
    expect(byDate.get("2026-01-22")).toMatchObject({
      posts: 0,
      words: 0,
      level: 0,
      counted: false,
    });
  });

  it("handles small distinct-count sets cleanly", () => {
    const [twoLevels] = layoutPublishingCalendar(2026, [
      { date: "2026-01-01", posts: 1, words: 10 },
      { date: "2026-01-02", posts: 3, words: 30 },
    ]);
    expect(twoLevels?.cells[0]?.level).toBe(2);
    expect(twoLevels?.cells[1]?.level).toBe(4);

    const [fourDistinct] = layoutPublishingCalendar(2026, [
      { date: "2026-01-01", posts: 1, words: 10 },
      { date: "2026-01-02", posts: 2, words: 20 },
      { date: "2026-01-03", posts: 3, words: 30 },
      { date: "2026-01-04", posts: 4, words: 40 },
    ]);
    expect(fourDistinct?.cells.slice(0, 4).map((c) => c.level)).toEqual([
      1, 2, 3, 4,
    ]);
  });
});

describe("layoutPublishingYears", () => {
  it("lays out a row per year with the year calendar's week columns", () => {
    // First post 2024-06-12; today 2026-03-04.
    const rows = layoutPublishingYears(
      [
        { date: "2024-06-12", posts: 1, words: 10 },
        { date: "2025-09-23", posts: 2, words: 200 },
        { date: "2025-09-25", posts: 2, words: 112 },
      ],
      "2026-03-04",
    );

    expect(rows.map((row) => row.year)).toEqual([2024, 2025, 2026]);
    // 2024 starts on a Monday and has 366 days: 53 weeks, the last one
    // Monday and Tuesday. 2025 starts on a Wednesday: 53 weeks as well.
    const [y2024, y2025, y2026] = rows;
    expect(y2024?.weeks).toHaveLength(53);
    expect(y2024?.weeks.at(-1)).toMatchObject({
      start: "2024-12-30",
      end: "2024-12-31",
      column: 53,
    });
    expect(y2025?.weeks[0]).toMatchObject({
      start: "2025-01-01",
      end: "2025-01-05",
      column: 1,
    });
    expect(y2025?.months[8]).toMatchObject({ columnStart: 36 });

    // Weeks before the first post are weeks without posts, not uncounted.
    expect(y2024?.weeks[0]).toMatchObject({
      posts: 0,
      words: 0,
      level: 0,
      counted: true,
    });
    // A week sums its days.
    expect(
      y2025?.weeks.find((week) => week.start === "2025-09-22"),
    ).toMatchObject({ end: "2025-09-28", posts: 4, words: 312 });

    // This week ends today; later weeks are not counted.
    const current = y2026?.weeks.find((week) => week.start === "2026-03-02");
    expect(current).toMatchObject({ end: "2026-03-04", counted: true });
    const next = y2026?.weeks.find((week) => week.start === "2026-03-09");
    expect(next).toMatchObject({ counted: false, posts: 0, level: 0 });
    expect(y2026?.weeks).toHaveLength(53);
  });

  it("spans 54 columns for a leap year that starts on a Sunday", () => {
    const [row] = layoutPublishingYears(
      [{ date: "2012-03-01", posts: 1, words: 1 }],
      "2012-12-31",
    );
    expect(row?.weeks).toHaveLength(54);
    expect(row?.weeks[0]).toMatchObject({
      start: "2012-01-01",
      end: "2012-01-01",
    });
  });

  it("levels weeks by percentiles of active weeks", () => {
    const [row] = layoutPublishingYears(
      [
        { date: "2026-01-05", posts: 1, words: 1 },
        { date: "2026-01-12", posts: 3, words: 1 },
      ],
      "2026-02-01",
    );
    const levels = row?.weeks
      .filter((week) => week.counted)
      .map((week) => week.level);
    expect(levels?.slice(0, 4)).toEqual([0, 2, 4, 0]);
  });
});

describe("layoutPublishingHeatmap", () => {
  const today = "2026-03-04";

  it("draws a year as its two halves", () => {
    const heatmap = layoutPublishingHeatmap({ year: 2026, days: [], today });
    expect(heatmap?.kind).toBe("year");
  });

  it("draws all time as weeks, whatever the span", () => {
    for (const first of ["2026-03-01", "2025-11-20", "2019-07-01"]) {
      const heatmap = layoutPublishingHeatmap({
        year: null,
        days: [{ date: first, posts: 1, words: 1 }],
        today,
      });
      expect(heatmap).toMatchObject({ kind: "weeks", columns: 53 });
    }
  });

  it("has nothing to draw for all time without posts", () => {
    expect(layoutPublishingHeatmap({ year: null, days: [], today })).toBeNull();
  });
});
