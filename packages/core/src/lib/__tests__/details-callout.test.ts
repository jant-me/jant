import { describe, expect, it } from "vitest";
import {
  parseMarkdownDocument,
  serializeMarkdownDocument,
} from "../markdown-manager.js";
import {
  extractBodyText,
  extractSummary,
  extractSummaryHtml,
} from "../summary.js";
import { renderTiptapDocument } from "../tiptap-render.js";

const html = (markdown: string): string =>
  renderTiptapDocument(parseMarkdownDocument(markdown));
const roundTrip = (markdown: string): string =>
  serializeMarkdownDocument(parseMarkdownDocument(markdown)).trim();

describe("Markdown written back as it was read", () => {
  it.each([
    [
      "a section",
      "<details>\n<summary>Title</summary>\n\nHi **b**\n\n- a\n- b\n\n</details>",
    ],
    [
      "one that starts open",
      "<details open>\n<summary>Title</summary>\n\nx\n\n</details>",
    ],
    ["one without a title", "<details>\n\nx\n\n</details>"],
    [
      "formatting in a title",
      "<details>\n<summary>A <strong>b</strong> <code>c</code></summary>\n\nx\n\n</details>",
    ],
    [
      "nesting",
      "<details>\n<summary>Out</summary>\n\n<details open>\n<summary>In</summary>\n\nx\n\n</details>\n\nafter\n\n</details>",
    ],
    [
      "a closing tag inside code",
      "<details>\n<summary>T</summary>\n\n```html\n</details>\n```\n\nuse `</details>`\n\n</details>",
    ],
    ["a callout", "> [!NOTE]\n> x\n>\n> - a\n> - b"],
    ["the case it was typed in", "> [!Warning]\n> x"],
    ["a title", "> [!TIP] My *own* title\n> x"],
    ["collapsed", "> [!note]- T\n> x"],
    ["collapsible, open", "> [!note]+\n> x"],
    ["only a title", "> [!IMPORTANT] That is all"],
    ["one in another", "> [!NOTE]\n> x\n>\n> > [!CAUTION]\n> > y"],
    ["a callout beside a quote", "> [!NOTE]\n> x\n\n> quote"],
  ])("%s", (_name, markdown) => {
    expect(roundTrip(markdown)).toBe(markdown);
  });

  it.each([
    "> [!info] Not one of the five\n> x",
    "> \\[!NOTE\\]\n> x",
    "> text first\n> [!NOTE]",
    "<details>\nnever closed",
    "The `<details>` tag",
    "\\<details\\>\n\nx",
  ])("leaves %j as it reads now", (markdown) => {
    const types = JSON.stringify(parseMarkdownDocument(markdown));
    expect(types).not.toMatch(/"(details|callout)"/);
    const again = roundTrip(markdown);
    expect(parseMarkdownDocument(again)).toEqual(
      parseMarkdownDocument(markdown),
    );
  });

  // Tiptap has its own spacing for the blocks of a list item.
  it("reads the same inside a list, whatever follows", () => {
    const markdown =
      "- a\n\n  <details>\n  <summary>T</summary>\n\n  x\n\n  </details>\n\n  > [!TIP]\n  > y\n\n  > quote\n- b";
    const document = parseMarkdownDocument(markdown);
    expect(document.content?.[0]?.content?.[0]?.content).toMatchObject([
      { type: "paragraph" },
      { type: "details" },
      { type: "callout" },
      { type: "blockquote" },
    ]);
    expect(parseMarkdownDocument(roundTrip(markdown))).toEqual(document);
  });

  it("keeps a raw HTML block a raw HTML block", () => {
    const markdown =
      "```jant-html\n<details><summary>T</summary><p>x</p></details>\n```";
    expect(parseMarkdownDocument(markdown).content?.[0]?.type).toBe(
      "htmlBlock",
    );
    expect(roundTrip(markdown)).toBe(markdown);
    expect(html(markdown)).toContain(
      "<details><summary>T</summary><p>x</p></details>",
    );
  });

  it("reads tags on one line, and a body with no blank lines", () => {
    expect(
      html("<details><summary>T</summary>one *two*</details>\n\nafter"),
    ).toBe(
      "<details><summary>T</summary><p>one <em>two</em></p></details><p>after</p>",
    );
  });
});

describe("published HTML", () => {
  it("renders a section", () => {
    expect(
      html("<details open>\n<summary>T</summary>\n\nx\n\n</details>"),
    ).toBe("<details open><summary>T</summary><p>x</p></details>");
  });

  it.each(["note", "tip", "important", "warning", "caution"])(
    "names a %s callout",
    (kind) => {
      const name = kind[0]?.toUpperCase() + kind.slice(1);
      expect(html(`> [!${kind}]\n> x`)).toBe(
        `<section class="callout" data-callout="${kind}" role="note"><p class="callout-title"><strong>${name}</strong></p><p>x</p></section>`,
      );
    },
  );

  it("makes one with `-` or `+` collapsible", () => {
    expect(html("> [!TIP]- T\n> x")).toBe(
      '<details class="callout" data-callout="tip"><summary class="callout-title"><strong>T</strong></summary><p>x</p></details>',
    );
    expect(html("> [!TIP]+\n> x")).toContain('data-callout="tip" open>');
  });

  it("escapes a title", () => {
    expect(html("> [!TIP] a <b & <script>\n> x")).not.toContain("<script>");
    expect(
      html("<details><summary><img src=x onerror=y></summary>x</details>"),
    ).not.toContain("<img");
  });
});

describe("text taken out of a body", () => {
  const body = JSON.stringify(
    parseMarkdownDocument(
      "intro\n\n<details>\n<summary>Quiz</summary>\n\nsecret answer\n\n</details>\n\n> [!WARNING]\n> shown",
    ),
  );

  it("indexes collapsed content for search", () => {
    const text = extractBodyText(body);
    for (const part of ["Quiz", "secret answer", "shown"]) {
      expect(text).toContain(part);
    }
  });

  it("keeps collapsed content out of excerpts", () => {
    const text = extractSummary(body);
    expect(text).toContain("Quiz");
    expect(text).toContain("Warning");
    expect(text).toContain("shown");
    expect(text).not.toContain("secret");
  });

  it("never cuts a section in half in a summary", () => {
    const long = Array.from({ length: 30 }, () => "word ".repeat(30)).join(
      "\n\n",
    );
    const summary = extractSummaryHtml(
      JSON.stringify(
        parseMarkdownDocument(
          `intro\n\n<details open>\n<summary>T</summary>\n\n${long}\n\n</details>\n\nafter`,
        ),
      ),
    );
    const opened = summary?.html.match(/<details/g)?.length ?? 0;
    const closed = summary?.html.match(/<\/details>/g)?.length ?? 0;
    expect(opened).toBe(closed);
  });
});
