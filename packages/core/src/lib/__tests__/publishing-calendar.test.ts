import { describe, expect, it } from "vitest";
import {
  layoutPublishingCalendar,
  layoutPublishingHeatmap,
  layoutPublishingMonths,
  layoutPublishingSpan,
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

describe("layoutPublishingSpan", () => {
  it("draws a span across New Year as one unbroken segment", () => {
    // First post Nov 20, 2025; today Mar 4, 2026: five months, one segment.
    const [segment, ...rest] = layoutPublishingSpan(
      "2025-11-20",
      "2026-03-04",
      [
        { date: "2025-11-20", posts: 1, words: 10 },
        { date: "2025-12-31", posts: 2, words: 20 },
        { date: "2026-01-01", posts: 3, words: 30 },
      ],
    );

    expect(rest).toHaveLength(0);
    expect(segment?.months.map((month) => month.date.toISOString())).toEqual([
      "2025-11-01T00:00:00.000Z",
      "2025-12-01T00:00:00.000Z",
      "2026-01-01T00:00:00.000Z",
      "2026-02-01T00:00:00.000Z",
      "2026-03-01T00:00:00.000Z",
    ]);
    const byDate = new Map(segment?.cells.map((cell) => [cell.date, cell]));
    // Before the first post and after today: not counted, not zero.
    expect(byDate.get("2025-11-19")).toMatchObject({ counted: false });
    expect(byDate.get("2025-11-20")).toMatchObject({ counted: true, level: 1 });
    expect(byDate.get("2025-11-21")).toMatchObject({ counted: true, level: 0 });
    // Dec 31 and Jan 1 sit in neighboring weeks, not across a break.
    const dec31 = byDate.get("2025-12-31");
    const jan1 = byDate.get("2026-01-01");
    expect(dec31).toMatchObject({ row: 3, counted: true, level: 3 });
    expect(jan1).toMatchObject({ row: 4, column: dec31?.column, level: 4 });
    expect(byDate.get("2026-03-04")).toMatchObject({ counted: true });
    expect(byDate.get("2026-03-05")).toMatchObject({ counted: false });
    // A short span still draws half a year's columns, so days keep their size.
    expect(segment?.columns).toBe(27);
    expect(segment?.months.at(-1)?.columnEnd).toBeLessThanOrEqual(27);
  });

  it("splits a span of more than six months in two, the earlier half taking the odd month", () => {
    // Thirteen months: March 2025 to March 2026.
    const segments = layoutPublishingSpan("2025-03-15", "2026-03-14", [
      { date: "2025-03-15", posts: 1, words: 1 },
    ]);
    expect(segments.map((segment) => segment.months.length)).toEqual([7, 6]);
    expect(segments[1]?.cells[0]?.date).toBe("2025-10-01");
    expect(segments[0]?.columns).toBeGreaterThan(27);
  });
});

describe("layoutPublishingMonths", () => {
  it("lays out years × months and marks months outside the span as not counted", () => {
    const rows = layoutPublishingMonths("2023-05-02", "2026-03-04", [
      { date: "2023-05-02", posts: 1, words: 10 },
      { date: "2023-05-20", posts: 1, words: 10 },
      { date: "2024-08-01", posts: 9, words: 90 },
      { date: "2026-03-01", posts: 1, words: 5 },
    ]);

    expect(rows.map((row) => row.year)).toEqual([2023, 2024, 2025, 2026]);
    // Each row totals the posts of its counted months.
    expect(rows.map((row) => row.posts)).toEqual([2, 9, 0, 1]);
    for (const row of rows) expect(row.months).toHaveLength(12);

    const [first, , , last] = rows;
    expect(first?.months[3]).toMatchObject({
      month: "2023-04",
      counted: false,
    });
    expect(first?.months[4]).toMatchObject({
      month: "2023-05",
      posts: 2,
      words: 20,
      counted: true,
    });
    // A counted month without posts is level 0, unlike a month not counted.
    expect(first?.months[5]).toMatchObject({ counted: true, level: 0 });
    expect(rows[1]?.months[7]).toMatchObject({ posts: 9, level: 4 });
    expect(last?.months[2]).toMatchObject({ month: "2026-03", counted: true });
    expect(last?.months[3]).toMatchObject({ month: "2026-04", counted: false });
  });
});

describe("layoutPublishingHeatmap", () => {
  const today = "2026-03-04";

  it("draws a single year as its two halves", () => {
    const heatmap = layoutPublishingHeatmap({ year: 2026, days: [], today });
    expect(heatmap?.kind).toBe("year");
  });

  it("draws all time as days up to 365 days and as months past that", () => {
    const at = (first: string) =>
      layoutPublishingHeatmap({
        year: null,
        days: [{ date: first, posts: 1, words: 1 }],
        today,
      })?.kind;
    expect(at("2026-03-04")).toBe("span");
    expect(at("2025-03-04")).toBe("span");
    expect(at("2025-03-03")).toBe("months");
    expect(at("2019-07-01")).toBe("months");
  });

  it("has nothing to draw for all time without posts", () => {
    expect(layoutPublishingHeatmap({ year: null, days: [], today })).toBeNull();
  });
});
