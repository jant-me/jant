/**
 * X post embeds on published pages.
 *
 * The server renders X's own embed markup (`blockquote.twitter-tweet`, see
 * `lib/embed-render.ts`). This module loads X's `widgets.js` the first time a
 * page has one, and asks it to upgrade posts inserted later — Datastar
 * fragments, the wander trail. A page without an X post never loads the
 * script. When the script is blocked or fails, the blockquote's link stays.
 */

const X_POST_SELECTOR =
  '.tiptap-embed-figure[data-provider="x"] blockquote.twitter-tweet';
const WIDGETS_SCRIPT_URL = "https://platform.twitter.com/widgets.js";

interface XWidgetsApi {
  widgets: { load(element?: globalThis.Element): unknown };
}

declare global {
  interface Window {
    twttr?: Partial<XWidgetsApi>;
  }
}

let widgetsPromise: Promise<XWidgetsApi | null> | null = null;

function loadWidgets(): Promise<XWidgetsApi | null> {
  widgetsPromise ??= new Promise((resolve) => {
    const script = document.createElement("script");
    script.src = WIDGETS_SCRIPT_URL;
    script.async = true;
    script.charset = "utf-8";
    script.addEventListener("load", () => {
      const api = window.twttr;
      resolve(api?.widgets ? (api as XWidgetsApi) : null);
    });
    script.addEventListener("error", () => resolve(null));
    document.head.appendChild(script);
  });
  return widgetsPromise;
}

/** Whether the page currently renders in dark mode, by the site's own rule. */
function isDarkPage(): boolean {
  const mode = document.documentElement.dataset.themeMode;
  if (mode === "dark") return true;
  if (mode === "light") return false;
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

/**
 * Upgrade X post blockquotes into X's widget, loading `widgets.js` once.
 *
 * @param posts - `blockquote.twitter-tweet` elements inside X embed figures
 * @returns A promise that settles once the widget script has been asked to render them
 * @example
 * await renderXPosts(document.querySelectorAll<HTMLElement>("blockquote.twitter-tweet"));
 */
export async function renderXPosts(
  posts: Iterable<HTMLElement>,
): Promise<void> {
  const pending = [...posts].filter((post) => !post.dataset.xEmbed);
  if (!pending.length) return;

  // The theme has to be on the markup before widgets.js reads it.
  const theme = isDarkPage() ? "dark" : "light";
  for (const post of pending) {
    post.dataset.xEmbed = "pending";
    post.dataset.theme = theme;
  }

  const api = await loadWidgets();
  if (!api) return;
  for (const post of pending) {
    // widgets.js scans the whole page when it first loads; asking it again
    // for an element it already upgraded is a no-op.
    if (post.isConnected) api.widgets.load(post.parentElement ?? post);
  }
}

function collectPosts(root: globalThis.Element, posts: Set<HTMLElement>): void {
  if (root.matches(X_POST_SELECTOR) && root instanceof HTMLElement) {
    posts.add(root);
  }
  for (const post of root.querySelectorAll<HTMLElement>(X_POST_SELECTOR)) {
    posts.add(post);
  }
}

/**
 * Render X posts on the page, including fragments inserted later.
 *
 * @returns The observer for subsequent changes to the page
 * @example
 * observeXEmbeds();
 */
export function observeXEmbeds(): globalThis.MutationObserver {
  void renderXPosts(
    document.body.querySelectorAll<HTMLElement>(X_POST_SELECTOR),
  );

  const observer = new globalThis.MutationObserver((records) => {
    const posts = new Set<HTMLElement>();
    for (const { addedNodes } of records) {
      for (const node of addedNodes) {
        if (node instanceof globalThis.Element) collectPosts(node, posts);
      }
    }
    void renderXPosts(posts);
  });
  observer.observe(document.body, { childList: true, subtree: true });
  return observer;
}
