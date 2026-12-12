// @vitest-environment happy-dom

import type { Editor } from "@tiptap/core";
import { afterEach, describe, expect, it } from "vitest";
import { createTiptapEditor } from "../create-editor.js";
import { readXResizeHeight } from "../embed-node.js";

const editors: Editor[] = [];

function createEditor(markdown: string): Editor {
  const element = document.createElement("div");
  element.className = "compose-tiptap-body";
  document.body.appendChild(element);
  const editor = createTiptapEditor({ element });
  editor.commands.setContent(markdown, { contentType: "markdown" });
  editors.push(editor);
  return editor;
}

function embedMarkdown(url: string): string {
  return ["```jant-embed", url, "```"].join("\n");
}

function previewOf(editor: Editor): HTMLElement {
  const preview = editor.view.dom.querySelector<HTMLElement>(
    ".tiptap-embed-card-preview",
  );
  if (!preview) throw new Error("No embed preview rendered");
  return preview;
}

afterEach(() => {
  while (editors.length > 0) editors.pop()?.destroy();
  document.body.innerHTML = "";
  document.documentElement.removeAttribute("data-theme-mode");
});

describe("embed card preview", () => {
  it("previews an iframe provider with its published iframe", () => {
    const editor = createEditor(
      embedMarkdown("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    );
    const preview = previewOf(editor);
    const iframe = preview.querySelector("iframe");

    expect(preview.hidden).toBe(false);
    expect(preview.dataset.orientation).toBe("landscape");
    expect(iframe?.getAttribute("src")).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(iframe?.getAttribute("sandbox")).toContain("allow-scripts");
    expect(iframe?.getAttribute("loading")).toBe("lazy");
  });

  it("previews an X post as X's own frame, themed, with no script", () => {
    document.documentElement.dataset.themeMode = "dark";
    const editor = createEditor(embedMarkdown("https://x.com/jack/status/20"));
    const preview = previewOf(editor);

    expect(preview.dataset.sizing).toBe("x-post");
    expect(preview.querySelector("iframe")?.getAttribute("src")).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true&theme=dark",
    );
    expect(editor.view.dom.querySelector("script")).toBeNull();
  });

  it("keeps the same frame when only the caption changes", () => {
    const editor = createEditor(embedMarkdown("https://vimeo.com/123456789"));
    const before = previewOf(editor).querySelector("iframe");

    let embedPos = -1;
    editor.state.doc.descendants((node, pos) => {
      if (node.type.name === "embed") embedPos = pos;
    });
    const node = editor.state.doc.nodeAt(embedPos)!;
    editor.view.dispatch(
      editor.state.tr.setNodeMarkup(embedPos, undefined, {
        ...node.attrs,
        caption: "A caption",
      }),
    );

    expect(previewOf(editor).querySelector("iframe")).toBe(before);
  });
});

describe("readXResizeHeight", () => {
  it("reads the height from X's resize message", () => {
    const message = JSON.stringify({
      "twttr.embed": {
        jsonrpc: "2.0",
        method: "twttr.private.resize",
        id: "embed-0",
        params: [{ width: 550, height: 224.5, data: { tweet_id: "20" } }],
      },
    });
    expect(readXResizeHeight(message)).toBe(225);
  });

  it("ignores X's other messages and unrelated data", () => {
    expect(
      readXResizeHeight(
        JSON.stringify({
          "twttr.embed": { method: "twttr.private.rendered", params: [{}] },
        }),
      ),
    ).toBeNull();
    expect(readXResizeHeight("not json")).toBeNull();
    expect(readXResizeHeight({ height: 300 })).toBeNull();
    expect(readXResizeHeight(null)).toBeNull();
  });
});
