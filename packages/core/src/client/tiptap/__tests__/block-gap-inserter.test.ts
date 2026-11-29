// @vitest-environment happy-dom

import type { Editor, JSONContent } from "@tiptap/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createTiptapEditor } from "../create-editor.js";
import {
  collectBlockGapBoundaries,
  measureBlockGap,
  pickBlockGapAtY,
} from "../block-gap-inserter.js";

const editors: Editor[] = [];

function rect(
  left: number,
  top: number,
  width: number,
  height: number,
): globalThis.DOMRect {
  return {
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON() {
      return this;
    },
  } as globalThis.DOMRect;
}

function mockRect(element: HTMLElement, box: globalThis.DOMRect): void {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue(box);
}

function createEditor(
  content: JSONContent | string,
  options: {
    insertParagraphLabel?: string;
    wrapInComposeBody?: boolean;
  } = {},
): { editor: Editor; host: HTMLElement; body: HTMLElement } {
  const body = document.createElement("div");
  if (options.wrapInComposeBody) {
    body.className = "compose-body";
  }
  const host = document.createElement("div");
  host.className = "compose-tiptap-body";
  body.appendChild(host);
  document.body.appendChild(body);

  const editor = createTiptapEditor({
    element: host,
    content: typeof content === "string" ? undefined : content,
    insertParagraphLabel: options.insertParagraphLabel,
  });

  if (typeof content === "string") {
    editor.commands.setContent(content);
  }

  editors.push(editor);
  return { editor, host, body };
}

function firePointerMove(
  target: globalThis.EventTarget,
  coords: { clientX: number; clientY: number },
  init: Partial<globalThis.PointerEventInit> = {},
): void {
  target.dispatchEvent(
    new PointerEvent("pointermove", {
      bubbles: true,
      pointerType: "mouse",
      buttons: 0,
      ...coords,
      ...init,
    }),
  );
}

afterEach(() => {
  while (editors.length > 0) {
    editors.pop()?.destroy();
  }
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

describe("collectBlockGapBoundaries", () => {
  it("returns no boundaries when every boundary touches a plain paragraph", () => {
    const { editor } = createEditor(
      "<p>Intro</p><blockquote><p>Quote</p></blockquote><p>Outro</p>",
    );

    expect(collectBlockGapBoundaries(editor.state.doc)).toEqual([]);
  });

  it("finds leading and between boundaries for adjacent non-paragraph blocks", () => {
    const { editor } = createEditor({
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Quote" }] },
          ],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Item" }],
                },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          content: [{ type: "text", text: "const x = 1;" }],
        },
        { type: "paragraph" },
      ],
    });

    const boundaries = collectBlockGapBoundaries(editor.state.doc);
    expect(boundaries.map((b) => [b.kind, b.prevType, b.nextType])).toEqual([
      ["leading", null, "blockquote"],
      ["between", "blockquote", "bulletList"],
      ["between", "bulletList", "codeBlock"],
    ]);
  });

  it("offers a gap before footnotes when preceded by a non-paragraph, never between or after footnotes", () => {
    const { editor } = createEditor({
      type: "doc",
      content: [
        {
          type: "codeBlock",
          content: [{ type: "text", text: "echo hi" }],
        },
        {
          type: "footnoteDefinition",
          attrs: { label: "1" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "First" }] },
          ],
        },
        {
          type: "footnoteDefinition",
          attrs: { label: "2" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Second" }] },
          ],
        },
      ],
    });

    const boundaries = collectBlockGapBoundaries(editor.state.doc);
    expect(boundaries.map((b) => [b.kind, b.prevType, b.nextType])).toEqual([
      ["leading", null, "codeBlock"],
      ["between", "codeBlock", "footnoteDefinition"],
    ]);
  });

  it("offers no gaps when only paragraphs precede footnote definitions", () => {
    const { editor } = createEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Body" }] },
        {
          type: "footnoteDefinition",
          attrs: { label: "1" },
          content: [
            { type: "paragraph", content: [{ type: "text", text: "Note" }] },
          ],
        },
      ],
    });

    expect(collectBlockGapBoundaries(editor.state.doc)).toEqual([]);
  });
});

describe("measureBlockGap & pickBlockGapAtY", () => {
  it("centers a between-gap without invading adjacent blocks when margin is wide", () => {
    const gap = measureBlockGap(
      {
        pos: 10,
        kind: "between",
        prevPos: 0,
        prevType: "blockquote",
        nextPos: 10,
        nextType: "codeBlock",
      },
      { top: 40, bottom: 100, height: 60 },
      { top: 124, bottom: 200, height: 76 },
      0,
      600,
    );

    expect(gap).not.toBeNull();
    expect(gap?.centerY).toBe(112);
    expect(gap?.hitTop).toBe(100);
    expect(gap?.hitBottom).toBe(124);
    expect(gap?.directTop).toBe(100);
    expect(gap?.directBottom).toBe(124);
  });

  it("clamps invasion on touching short blocks and omits direct tap bounds", () => {
    const gap = measureBlockGap(
      {
        pos: 10,
        kind: "between",
        prevPos: 0,
        prevType: "horizontalRule",
        nextPos: 10,
        nextType: "horizontalRule",
      },
      { top: 92, bottom: 100, height: 8 },
      { top: 100, bottom: 108, height: 8 },
      0,
      600,
    );

    expect(gap).not.toBeNull();
    expect(gap?.centerY).toBe(100);
    // 25% of 8px height = 2px max invasion on either side
    expect(gap?.hitTop).toBe(98);
    expect(gap?.hitBottom).toBe(102);
    expect(gap?.directTop).toBeNull();
    expect(gap?.directBottom).toBeNull();
  });

  it("returns null when the gap center is scrolled outside the clip region", () => {
    const gap = measureBlockGap(
      {
        pos: 10,
        kind: "between",
        prevPos: 0,
        prevType: "blockquote",
        nextPos: 10,
        nextType: "codeBlock",
      },
      { top: -100, bottom: -40, height: 60 },
      { top: -20, bottom: 40, height: 60 },
      0,
      600,
    );

    expect(gap).toBeNull();
  });

  it("returns null when a leading block top or trailing block bottom is scrolled outside the clip region", () => {
    const scrolledLeading = measureBlockGap(
      {
        pos: 0,
        kind: "leading",
        prevPos: null,
        prevType: null,
        nextPos: 0,
        nextType: "blockquote",
      },
      null,
      { top: -40, bottom: 200, height: 240 },
      0,
      600,
    );
    expect(scrolledLeading).toBeNull();

    const scrolledTrailing = measureBlockGap(
      {
        pos: 20,
        kind: "trailing",
        prevPos: 0,
        prevType: "codeBlock",
        nextPos: null,
        nextType: null,
      },
      { top: 480, bottom: 640, height: 160 },
      null,
      0,
      600,
    );
    expect(scrolledTrailing).toBeNull();
  });

  it("picks the closest matching gap by centerY", () => {
    const a = measureBlockGap(
      {
        pos: 5,
        kind: "between",
        prevPos: 0,
        prevType: "blockquote",
        nextPos: 5,
        nextType: "horizontalRule",
      },
      { top: 40, bottom: 90, height: 50 },
      { top: 100, bottom: 108, height: 8 },
      0,
      600,
    )!;
    const b = measureBlockGap(
      {
        pos: 6,
        kind: "between",
        prevPos: 5,
        prevType: "horizontalRule",
        nextPos: 6,
        nextType: "codeBlock",
      },
      { top: 100, bottom: 108, height: 8 },
      { top: 118, bottom: 180, height: 62 },
      0,
      600,
    )!;

    expect(pickBlockGapAtY([a, b], 95)?.boundary.pos).toBe(5);
    expect(pickBlockGapAtY([a, b], 114)?.boundary.pos).toBe(6);
  });
});

describe("BlockGapInserter integration", () => {
  it("reveals on hover between adjacent blocks, inserts a paragraph on click, and undoes cleanly", () => {
    const { editor, host } = createEditor(
      "<blockquote><p>First</p></blockquote><ul><li><p>Second</p></li></ul><p>End</p>",
      { insertParagraphLabel: "插入段落" },
    );

    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    );
    expect(button).not.toBeNull();
    expect(button?.getAttribute("aria-label")).toBe("插入段落");
    expect(button?.dataset.visible).toBe("false");
    expect(host.classList.contains("tiptap-gap-host")).toBe(true);

    const blockquoteEl = editor.view.dom.querySelector("blockquote")!;
    const listEl = editor.view.dom.querySelector("ul")!;
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(blockquoteEl, rect(100, 50, 600, 60)); // bottom = 110
    mockRect(listEl, rect(100, 134, 600, 60)); // top = 134, midpoint = 122

    // Hovering inside the blockquote text does not reveal the bar.
    firePointerMove(host, { clientX: 240, clientY: 80 });
    expect(button?.dataset.visible).toBe("false");

    // Hovering the gap midpoint reveals the bar centered at y=122 (top = 122 - 10 - 50 = 62px).
    firePointerMove(host, { clientX: 240, clientY: 122 });
    expect(button?.dataset.visible).toBe("true");
    expect(button?.style.top).toBe("62px");
    expect(button?.style.width).toBe("600px");

    // Clicking inserts an empty paragraph between blockquote and bulletList.
    button!.click();

    expect(button?.dataset.visible).toBe("false");
    const types = editor.state.doc.content.content.map((n) => n.type.name);
    expect(types).toEqual([
      "blockquote",
      "paragraph",
      "bulletList",
      "paragraph",
    ]);
    expect(editor.state.selection.$from.parent.type.name).toBe("paragraph");
    expect(editor.state.selection.$from.parent.textContent).toBe("");

    // Single undo step restores the original adjacent blocks.
    editor.commands.undo();
    const afterUndo = editor.state.doc.content.content.map((n) => n.type.name);
    expect(afterUndo).toEqual(["blockquote", "bulletList", "paragraph"]);
  });

  it("uses inner <table> and <pre> rects for table and codeBlock boundaries", () => {
    const { editor, host } = createEditor({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  content: [
                    {
                      type: "paragraph",
                      content: [{ type: "text", text: "A" }],
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          type: "codeBlock",
          content: [{ type: "text", text: "code()" }],
        },
        { type: "paragraph" },
      ],
    });

    const tableWrapper =
      editor.view.dom.querySelector<HTMLElement>(".tableWrapper")!;
    const tableEl = tableWrapper.querySelector<HTMLElement>("table")!;
    const codeWrapper =
      editor.view.dom.querySelector<HTMLElement>(".tiptap-code-block")!;
    const preEl = codeWrapper.querySelector<HTMLElement>("pre")!;

    mockRect(host, rect(100, 40, 600, 500));
    mockRect(editor.view.dom, rect(100, 40, 600, 500));
    // Wrapper extends beyond inner table's margin; visual gap sits between table (bottom 140) and pre (top 180).
    mockRect(tableWrapper, rect(100, 40, 600, 130));
    mockRect(tableEl, rect(100, 60, 600, 80)); // bottom = 140
    mockRect(codeWrapper, rect(100, 170, 600, 100));
    mockRect(preEl, rect(100, 180, 600, 80)); // top = 180 -> midpoint = 160

    firePointerMove(host, { clientX: 300, clientY: 160 });

    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;
    expect(button.dataset.visible).toBe("true");
    // centerY = 160 -> barTopViewport = 150 -> cssTop = 150 - 40 = 110px
    expect(button.style.top).toBe("110px");

    button.click();
    const types = editor.state.doc.content.content.map((n) => n.type.name);
    expect(types).toEqual(["table", "paragraph", "codeBlock", "paragraph"]);
  });

  it("suppresses hover during pointer drag, typing, sibling input hover, and open slash menu", () => {
    const { editor, host, body } = createEditor(
      "<blockquote><p>A</p></blockquote><blockquote><p>B</p></blockquote><p>End</p>",
      { wrapInComposeBody: true },
    );

    const titleInput = document.createElement("input");
    titleInput.type = "text";
    body.insertBefore(titleInput, host);

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 80, 600, 400));
    mockRect(editor.view.dom, rect(100, 80, 600, 400));
    mockRect(quotes[0]!, rect(100, 80, 600, 40)); // top = 80, bottom = 120
    mockRect(quotes[1]!, rect(100, 144, 600, 40)); // top = 144, midpoint = 132

    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;

    // Hovering while dragging (buttons: 1) stays hidden.
    firePointerMove(host, { clientX: 250, clientY: 132 }, { buttons: 1 });
    expect(button.dataset.visible).toBe("false");

    // Normal hover shows it, then typing hides it.
    firePointerMove(host, { clientX: 250, clientY: 132 });
    expect(button.dataset.visible).toBe("true");
    editor.view.dom.dispatchEvent(new KeyboardEvent("keydown", { key: "a" }));
    expect(button.dataset.visible).toBe("false");

    // Hovering a sibling input (e.g. post title right above the leading block) stays hidden.
    firePointerMove(titleInput, { clientX: 250, clientY: 74 });
    expect(button.dataset.visible).toBe("false");

    // An open slash menu suppresses the gap bar.
    const slashMenu = document.createElement("div");
    slashMenu.className = "tiptap-slash-menu";
    document.body.appendChild(slashMenu);
    mockRect(slashMenu, rect(150, 100, 200, 180));
    firePointerMove(host, { clientX: 250, clientY: 132 });
    expect(button.dataset.visible).toBe("false");
  });

  it("nudges the + pill to the start when table controls overlap the center", () => {
    const { editor, host } = createEditor(
      "<blockquote><p>A</p></blockquote><blockquote><p>B</p></blockquote><p>End</p>",
    );

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(quotes[0]!, rect(100, 50, 600, 40)); // bottom = 90
    mockRect(quotes[1]!, rect(100, 114, 600, 40)); // top = 114, midpoint = 102

    const tableControls = document.createElement("div");
    tableControls.className = "tiptap-table-controls";
    document.body.appendChild(tableControls);
    // Centered at x=400 (host 100..700), vertically overlapping y=102.
    mockRect(tableControls, rect(345, 76, 110, 36));

    firePointerMove(host, { clientX: 180, clientY: 102 });

    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;
    expect(button.dataset.visible).toBe("true");
    expect(button.dataset.pillAlign).toBe("start");
  });

  it("supports direct hover-less taps in the bare vertical gap and ignores drags", () => {
    const { editor, host } = createEditor(
      "<blockquote><p>A</p></blockquote><blockquote><p>B</p></blockquote><p>End</p>",
    );

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(quotes[0]!, rect(100, 50, 600, 40)); // bottom = 90
    mockRect(quotes[1]!, rect(100, 114, 600, 40)); // top = 114

    // A pointerdown + click with large drag delta does not insert.
    editor.view.dom.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 200,
        clientY: 102,
      }),
    );
    editor.view.dom.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        button: 0,
        clientX: 240,
        clientY: 102,
      }),
    );
    expect(editor.state.doc.content.content.map((n) => n.type.name)).toEqual([
      "blockquote",
      "blockquote",
      "paragraph",
    ]);

    // A clean tap directly on view.dom in the bare gap inserts a paragraph.
    editor.view.dom.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 200,
        clientY: 102,
      }),
    );
    editor.view.dom.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        button: 0,
        clientX: 201,
        clientY: 102,
      }),
    );
    expect(editor.state.doc.content.content.map((n) => n.type.name)).toEqual([
      "blockquote",
      "paragraph",
      "blockquote",
      "paragraph",
    ]);
  });

  it("stays inactive when non-editable and cleans up DOM on destroy", () => {
    const { editor, host } = createEditor(
      "<blockquote><p>A</p></blockquote><blockquote><p>B</p></blockquote>",
    );
    editor.setEditable(false);

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(quotes[0]!, rect(100, 50, 600, 40));
    mockRect(quotes[1]!, rect(100, 114, 600, 40));

    firePointerMove(host, { clientX: 250, clientY: 102 });
    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;
    expect(button.dataset.visible).toBe("false");

    editor.destroy();
    expect(host.querySelector(".tiptap-block-gap-inserter")).toBeNull();
    expect(host.classList.contains("tiptap-gap-host")).toBe(false);
  });

  it("survives 1px pointer jitter while clicking the + button and clears geometry on hide", () => {
    const { editor, host } = createEditor({
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "A" }] },
          ],
        },
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "B" }] },
          ],
        },
        { type: "paragraph" },
      ],
    });

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(quotes[0]!, rect(100, 50, 600, 40));
    mockRect(quotes[1]!, rect(100, 114, 600, 40));

    firePointerMove(host, { clientX: 250, clientY: 102 });
    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;
    expect(button.dataset.visible).toBe("true");
    expect(button.style.top).toBe("42px");

    // Press button, twitch pointer 1px with buttons=1, then release and click.
    button.dispatchEvent(
      new PointerEvent("pointerdown", { bubbles: true, button: 0, buttons: 1 }),
    );
    firePointerMove(button, { clientX: 251, clientY: 102 }, { buttons: 1 });
    expect(button.dataset.visible).toBe("true");

    button.dispatchEvent(
      new PointerEvent("pointerup", { bubbles: true, button: 0, buttons: 0 }),
    );
    button.click();

    expect(editor.state.doc.content.content.map((n) => n.type.name)).toEqual([
      "blockquote",
      "paragraph",
      "blockquote",
      "paragraph",
    ]);
    // Geometry is cleared on hide so stale top/width never extends scroll height.
    expect(button.dataset.visible).toBe("false");
    expect(button.style.top).toBe("");
    expect(button.style.left).toBe("");
    expect(button.style.width).toBe("");
  });

  it("suppresses link input, table size picker, image toolbar SVGs, and popup-dismissing gap clicks", () => {
    const { editor, host } = createEditor({
      type: "doc",
      content: [
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "A" }] },
          ],
        },
        {
          type: "blockquote",
          content: [
            { type: "paragraph", content: [{ type: "text", text: "B" }] },
          ],
        },
        { type: "paragraph" },
      ],
    });

    const quotes = editor.view.dom.querySelectorAll<HTMLElement>("blockquote");
    mockRect(host, rect(100, 50, 600, 400));
    mockRect(editor.view.dom, rect(100, 50, 600, 400));
    mockRect(quotes[0]!, rect(100, 50, 600, 40));
    mockRect(quotes[1]!, rect(100, 114, 600, 40));

    const button = host.querySelector<HTMLButtonElement>(
      ".tiptap-block-gap-inserter",
    )!;

    // Open `.tiptap-link-input` blocks hover AND blocks direct gap clicks even
    // if the popup closes between pointerdown and click.
    const linkInput = document.createElement("div");
    linkInput.className = "tiptap-link-input";
    document.body.appendChild(linkInput);
    mockRect(linkInput, rect(180, 70, 220, 40));

    firePointerMove(host, { clientX: 250, clientY: 102 });
    expect(button.dataset.visible).toBe("false");

    editor.view.dom.dispatchEvent(
      new PointerEvent("pointerdown", {
        bubbles: true,
        button: 0,
        clientX: 250,
        clientY: 102,
      }),
    );
    // Simulate capture-phase mousedown dismissing the popup before click fires.
    linkInput.remove();
    editor.view.dom.dispatchEvent(
      new MouseEvent("click", {
        bubbles: true,
        button: 0,
        clientX: 250,
        clientY: 102,
      }),
    );
    expect(editor.state.doc.content.content.map((n) => n.type.name)).toEqual([
      "blockquote",
      "blockquote",
      "paragraph",
    ]);

    // Open `.tiptap-table-size-picker` suppresses hover.
    const sizePicker = document.createElement("div");
    sizePicker.className = "tiptap-table-size-picker";
    document.body.appendChild(sizePicker);
    mockRect(sizePicker, rect(180, 70, 180, 180));
    firePointerMove(host, { clientX: 250, clientY: 102 });
    expect(button.dataset.visible).toBe("false");
    sizePicker.remove();

    // Hovering an SVG inside `.tiptap-image-toolbar` hides an active gap bar.
    firePointerMove(host, { clientX: 250, clientY: 102 });
    expect(button.dataset.visible).toBe("true");
    const imgToolbar = document.createElement("div");
    imgToolbar.className = "tiptap-image-toolbar";
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    imgToolbar.appendChild(svg);
    host.appendChild(imgToolbar);
    firePointerMove(svg, { clientX: 250, clientY: 102 });
    expect(button.dataset.visible).toBe("false");
  });

  it("skips layout measurement on pointermove for plain-paragraph documents", () => {
    const { editor, host } = createEditor("<p>One</p><p>Two</p>");
    const rectSpy = vi.spyOn(editor.view.dom, "getBoundingClientRect");

    firePointerMove(host, { clientX: 200, clientY: 100 });
    expect(rectSpy).not.toHaveBeenCalled();
  });
});
