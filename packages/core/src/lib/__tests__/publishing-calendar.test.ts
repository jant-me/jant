import { describe, expect, it } from "vitest";
import { layoutPublishingCalendar } from "../publishing-calendar.js";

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
