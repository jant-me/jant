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
    // 2024-02-29 is a Thursday (row 4).
    expect(leapDay).toMatchObject({
      date: "2024-02-29",
      row: 4,
      posts: 1,
      words: 3,
      intensity: 100,
      counted: true,
    });
  });

  it("scales fill intensity from 25 to 100 against the busiest day and marks uncounted days", () => {
    const [first] = layoutPublishingCalendar(2026, [
      { date: "2026-01-01", posts: 0, words: 0 },
      { date: "2026-01-02", posts: 2, words: 20 },
      { date: "2026-01-03", posts: 4, words: 50 },
    ]);

    const jan1 = first?.cells[0];
    const jan2 = first?.cells[1];
    const jan3 = first?.cells[2];
    const jan4 = first?.cells[3];

    expect(jan1).toMatchObject({ posts: 0, intensity: 0, counted: true });
    expect(jan2).toMatchObject({ posts: 2, intensity: 62.5, counted: true });
    expect(jan3).toMatchObject({ posts: 4, intensity: 100, counted: true });
    expect(jan4).toMatchObject({
      date: "2026-01-04",
      posts: 0,
      words: 0,
      intensity: 0,
      counted: false,
    });
  });
});
