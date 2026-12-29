// @vitest-environment happy-dom

import { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import { afterEach, describe, expect, it } from "vitest";
import {
  parseMarkdownDocument,
  serializeMarkdownDocument,
} from "../../../lib/markdown-manager.js";
import { createEditorExtensions } from "../extensions.js";

const editors: Editor[] = [];

function createEditor(markdown: string): Editor {
  const element = document.createElement("div");
  document.body.appendChild(element);
  const editor = new Editor({
    element,
    extensions: createEditorExtensions(),
    content: parseMarkdownDocument(markdown),
  });
  editors.push(editor);
  return editor;
}

/** Put the caret in the first textblock whose text is `text`. */
function setCaret(editor: Editor, text: string, edge: "start" | "end"): void {
  let position = -1;
  editor.state.doc.descendants((node, pos) => {
    if (position >= 0 || !node.isTextblock || node.textContent !== text) return;
    position = pos + 1 + (edge === "end" ? node.content.size : 0);
  });
  if (position < 0) throw new Error(`No textblock reads "${text}"`);
  editor.view.dispatch(
    editor.state.tr.setSelection(
      TextSelection.create(editor.state.doc, position),
    ),
  );
}

function press(editor: Editor, key: string): boolean {
  return Boolean(
    editor.view.someProp("handleKeyDown", (handler) =>
      handler(editor.view, new KeyboardEvent("keydown", { key, code: key })),
    ),
  );
}

function type(editor: Editor, text: string): void {
  for (const character of text) {
    const { from, to } = editor.state.selection;
    const insert = () => editor.state.tr.insertText(character, from, to);
    const handled = editor.view.someProp("handleTextInput", (handler) =>
      handler(editor.view, from, to, character, insert),
    );
    if (!handled) editor.view.dispatch(insert());
  }
}

function markdown(editor: Editor): string {
  return serializeMarkdownDocument(editor.getJSON()).trim();
}

afterEach(() => {
  for (const editor of editors.splice(0)) editor.destroy();
  document.body.replaceChildren();
});

describe("inserting", () => {
  it("adds a section with the caret in its title, then its body", () => {
    const editor = createEditor("");
    editor.commands.insertDetails();
    type(editor, "Packing list");
    press(editor, "Enter");
    type(editor, "Socks");
    expect(markdown(editor)).toBe(
      "<details>\n<summary>Packing list</summary>\n\nSocks\n\n</details>",
    );
  });

  it("wraps the paragraph the caret is in", () => {
    const editor = createEditor("before\n\nkeep me\n\nafter");
    setCaret(editor, "keep me", "end");
    editor.commands.insertCallout();
    expect(markdown(editor)).toBe("before\n\n> [!NOTE]\n> keep me\n\nafter");
    expect(editor.state.selection.$from.parent.type.name).toBe("calloutTitle");
  });

  it("wraps a whole list, which cannot hold a section as its first block", () => {
    const editor = createEditor("- one\n- two");
    setCaret(editor, "one", "end");
    editor.commands.insertDetails();
    expect(markdown(editor)).toBe("<details>\n\n- one\n- two\n\n</details>");
  });

  it("reads the callout shorthand in a quote, up to the space", () => {
    const editor = createEditor("");
    type(editor, "> [!warning]- Mind the gap");
    press(editor, "Enter");
    type(editor, "Body");
    expect(markdown(editor)).toBe("> [!warning]- Mind the gap\n> Body");
  });

  it("reads the shorthand on Enter as well", () => {
    const editor = createEditor("");
    type(editor, "> [!NOTE]");
    press(editor, "Enter");
    type(editor, "Body");
    expect(markdown(editor)).toBe("> [!NOTE]\n> Body");
  });

  it("leaves other bracketed words and other places as typed", () => {
    const quote = createEditor("");
    type(quote, "> [!info] x");
    expect(quote.getJSON().content?.[0]?.type).toBe("blockquote");

    const paragraph = createEditor("");
    type(paragraph, "[!note] x");
    expect(paragraph.getJSON().content?.[0]?.type).toBe("paragraph");
  });

  it("turns an older post's literal marker into a callout only on request", () => {
    const editor = createEditor("> \\[!NOTE\\]\n> old body");
    expect(editor.getJSON().content?.[0]?.type).toBe("blockquote");
    setCaret(editor, "[!NOTE]\nold body", "end");
    press(editor, "Enter");
    expect(editor.getJSON().content?.[0]?.type).toBe("blockquote");
  });
});

describe("keys", () => {
  const SECTION =
    "<details>\n<summary>Title</summary>\n\nfirst\n\nsecond\n\n</details>\n\nafter";

  it("splits a title into the body on Enter", () => {
    const editor = createEditor(SECTION);
    setCaret(editor, "Title", "start");
    editor.commands.setTextSelection(editor.state.selection.from + 2);
    press(editor, "Enter");
    expect(markdown(editor)).toContain(
      "<summary>Ti</summary>\n\ntle\n\nfirst\n\nsecond",
    );
    expect(editor.state.selection.$from.parent.textContent).toBe("tle");
  });

  it("removes the block and keeps its content on Backspace in the title", () => {
    const editor = createEditor(SECTION);
    setCaret(editor, "Title", "start");
    press(editor, "Backspace");
    expect(markdown(editor)).toBe("Title\n\nfirst\n\nsecond\n\nafter");
  });

  it("removes a freshly inserted block with one Backspace", () => {
    const editor = createEditor("");
    editor.commands.insertCallout();
    press(editor, "Backspace");
    expect(markdown(editor)).toBe("");
  });

  it("joins the first line to the title from either side", () => {
    for (const [text, edge, key] of [
      ["first", "start", "Backspace"],
      ["Title", "end", "Delete"],
    ] as const) {
      const editor = createEditor(SECTION);
      setCaret(editor, text, edge);
      expect(press(editor, key)).toBe(true);
      expect(markdown(editor)).toContain(
        "<summary>Titlefirst</summary>\n\nsecond",
      );
    }
  });

  it("joins the only line without leaving the block invalid", () => {
    const editor = createEditor("> [!TIP] Title\n> only");
    setCaret(editor, "only", "start");
    press(editor, "Backspace");
    expect(() => editor.state.doc.check()).not.toThrow();
    expect(markdown(editor)).toBe("> [!TIP] Titleonly");
  });

  it("joins the line after a block to the end of its body", () => {
    const editor = createEditor(SECTION);
    setCaret(editor, "after", "start");
    press(editor, "Backspace");
    expect(markdown(editor)).toContain("secondafter\n\n</details>");
  });

  it("leaves the block on Enter in an empty last line", () => {
    const editor = createEditor(SECTION);
    setCaret(editor, "second", "end");
    press(editor, "Enter");
    press(editor, "Enter");
    type(editor, "outside");
    expect(markdown(editor)).toContain("second\n\n</details>\n\noutside");
  });
});

describe("controls", () => {
  function pick(select: globalThis.HTMLSelectElement, value: string): void {
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }

  it("sets how a section starts, and shows its body either way", () => {
    const editor = createEditor(
      "<details>\n<summary>T</summary>\n\nx\n\n</details>",
    );
    const view = editor.view.dom.querySelector<HTMLElement>(".tiptap-details");
    const select = view?.querySelector("select");
    if (!view || !select) throw new Error("no controls");
    expect(select.value).toBe("closed");
    pick(select, "open");
    expect(view.dataset.open).toBe("true");
    expect(markdown(editor)).toContain("<details open>");
    expect(view.textContent).toContain("x");
  });

  it("switches a callout's kind and keeps its content", () => {
    const editor = createEditor("> [!note]- T\n> x");
    const selects = editor.view.dom.querySelectorAll("select");
    expect([...selects].map((select) => select.value)).toEqual([
      "note",
      "closed",
    ]);
    pick(selects[0] as globalThis.HTMLSelectElement, "caution");
    expect(markdown(editor)).toBe("> [!CAUTION]- T\n> x");
    expect(
      editor.view.dom.querySelector<HTMLElement>(".callout")?.dataset.callout,
    ).toBe("caution");
  });

  it("hides the starting state on a callout that does not collapse", () => {
    const editor = createEditor("> [!NOTE]\n> x");
    const pickers = editor.view.dom.querySelectorAll<HTMLElement>(
      ".tiptap-block-picker",
    );
    expect([...pickers].map((picker) => picker.hidden)).toEqual([false, true]);
  });
});

describe("rich HTML paste", () => {
  it("keeps a section copied from a web page", () => {
    const editor = createEditor("");
    editor.commands.setContent(
      "<details open><summary>Title</summary><p>one</p><p>two</p></details>",
    );
    expect(markdown(editor)).toBe(
      "<details open>\n<summary>Title</summary>\n\none\n\ntwo\n\n</details>",
    );
  });

  it("reads its own copied callout back, collapsible or not", () => {
    const source = "> [!TIP]+ T\n> x\n\n> [!WARNING]\n> y";
    const editor = createEditor(source);
    const html = editor.getHTML();
    editor.commands.setContent(html);
    expect(markdown(editor)).toBe(source);
  });

  it("reads an incomplete tag as the server does, as text", () => {
    const editor = createEditor("");
    for (const source of [
      "<details>\nunclosed\n\nafter",
      "</details>\n\nafter",
      "<summary>alone</summary>\n\nafter",
    ]) {
      const parsed = editor.markdown?.parse(source);
      expect(parsed?.content).toEqual([
        {
          type: "paragraph",
          content: [{ type: "text", text: source.split("\n\n")[0] }],
        },
        { type: "paragraph", content: [{ type: "text", text: "after" }] },
      ]);
    }
  });
});
