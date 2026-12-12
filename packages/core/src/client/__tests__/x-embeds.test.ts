// @vitest-environment happy-dom

import { beforeEach, describe, expect, it, vi } from "vitest";

const WIDGETS_SCRIPT_URL = "https://platform.twitter.com/widgets.js";

const X_FIGURE =
  '<figure class="tiptap-embed-figure" data-provider="x" data-orientation="auto">' +
  '<div class="tiptap-embed-frame"><blockquote class="twitter-tweet" data-dnt="true">' +
  '<a class="tiptap-embed-fallback" href="https://twitter.com/jack/status/20">X →</a>' +
  "</blockquote></div></figure>";

/** Scripts the module appended; held back so happy-dom never fetches them. */
let appended: Node[] = [];

function widgetScripts(): globalThis.HTMLScriptElement[] {
  return appended.filter(
    (node): node is globalThis.HTMLScriptElement =>
      node instanceof globalThis.HTMLScriptElement &&
      node.src === WIDGETS_SCRIPT_URL,
  );
}

/** Stand in for widgets.js: define the API, then fire `load`. */
type WidgetsLoad = (element?: globalThis.Element) => unknown;

function finishWidgetsLoad(load: WidgetsLoad): void {
  window.twttr = { widgets: { load } };
  for (const script of widgetScripts()) {
    script.dispatchEvent(new Event("load"));
  }
}

describe("X post embeds", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.restoreAllMocks();
    appended = [];
    vi.spyOn(document.head, "appendChild").mockImplementation((node) => {
      appended.push(node);
      return node;
    });
    document.body.replaceChildren();
    document.documentElement.removeAttribute("data-theme-mode");
    delete window.twttr;
  });

  it("does not load widgets.js on a page without an X post", async () => {
    const { observeXEmbeds } = await import("../x-embeds.js");
    document.body.innerHTML =
      '<figure class="tiptap-embed-figure" data-provider="youtube"></figure>';
    const observer = observeXEmbeds();
    await Promise.resolve();
    expect(widgetScripts()).toHaveLength(0);
    observer.disconnect();
  });

  it("loads widgets.js once and hands each post to it with the page theme", async () => {
    const { observeXEmbeds } = await import("../x-embeds.js");
    document.documentElement.dataset.themeMode = "dark";
    document.body.innerHTML = `<article data-post-body>${X_FIGURE}</article>`;
    const observer = observeXEmbeds();

    const inserted = document.createElement("div");
    inserted.innerHTML = X_FIGURE;
    document.body.appendChild(inserted);

    const quotes = document.querySelectorAll<HTMLElement>(
      "blockquote.twitter-tweet",
    );
    await vi.waitFor(() => {
      expect(quotes[1]?.dataset.xEmbed).toBe("pending");
    });
    expect(widgetScripts()).toHaveLength(1);
    for (const quote of quotes) expect(quote.dataset.theme).toBe("dark");

    const load = vi.fn<WidgetsLoad>();
    finishWidgetsLoad(load);
    await vi.waitFor(() => {
      expect(load).toHaveBeenCalledTimes(2);
    });
    expect(load).toHaveBeenCalledWith(quotes[0]!.parentElement);
    expect(load).toHaveBeenCalledWith(quotes[1]!.parentElement);
    observer.disconnect();
  });

  it("leaves the link in place when widgets.js fails to load", async () => {
    const { renderXPosts } = await import("../x-embeds.js");
    document.body.innerHTML = X_FIGURE;
    const quote = document.querySelector<HTMLElement>(
      "blockquote.twitter-tweet",
    )!;
    const rendering = renderXPosts([quote]);
    for (const script of widgetScripts()) {
      script.dispatchEvent(new Event("error"));
    }
    await rendering;
    expect(quote.querySelector("a")?.getAttribute("href")).toBe(
      "https://twitter.com/jack/status/20",
    );
  });
});
