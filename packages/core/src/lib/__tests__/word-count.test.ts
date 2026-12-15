import { describe, expect, it } from "vitest";
import { countPostWords, countWords } from "../word-count.js";

function body(...nodes: object[]): string {
  return JSON.stringify({
    type: "doc",
    content: [{ type: "paragraph", content: nodes }],
  });
}

describe("countWords", () => {
  it("counts each CJK character and each other word once", () => {
    expect(countWords("Hello 世界")).toBe(3);
    expect(countWords("ひらがな カタカナ")).toBe(8);
    expect(countWords("")).toBe(0);
    expect(countWords(" — , ")).toBe(0);
  });

  it("keeps apostrophes and hyphens inside a word", () => {
    expect(countWords("don't stop the well-known 2026-12-15 plan")).toBe(6);
    expect(countWords("it’s")).toBe(1);
  });

  it("splits a word where CJK text begins", () => {
    expect(countWords("Jant的设计")).toBe(4);
  });
});

describe("countPostWords", () => {
  it("counts a note's or link's title and body", () => {
    const text = body({ type: "text", text: "two words" });
    expect(
      countPostWords({
        format: "note",
        title: "新年",
        body: text,
        quoteText: null,
      }),
    ).toBe(4);
    expect(
      countPostWords({
        format: "link",
        title: "A link",
        body: text,
        quoteText: null,
      }),
    ).toBe(4);
  });

  it("counts a quote's text and body, not its author", () => {
    expect(
      countPostWords({
        format: "quote",
        title: "Laozi",
        body: body({ type: "text", text: "Short" }),
        quoteText: "上善若水",
      }),
    ).toBe(5);
  });

  it("leaves link destinations out of the body", () => {
    const text = body({
      type: "text",
      text: "read",
      marks: [{ type: "link", attrs: { href: "https://example.org/a-b" } }],
    });
    expect(
      countPostWords({
        format: "note",
        title: null,
        body: text,
        quoteText: null,
      }),
    ).toBe(1);
  });

  it("counts nothing for a post without text", () => {
    expect(
      countPostWords({
        format: "note",
        title: null,
        body: null,
        quoteText: null,
      }),
    ).toBe(0);
  });
});
