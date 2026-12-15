/**
 * Opens the "Share as image" dialog: from a post menu, the author's or a
 * reader's, from the `/wander` trail, and from the publishing stats page.
 *
 * The dialog and snapdom ship in their own bundle, and their styles in their
 * own stylesheet. The menu starts loading both when it opens; picking the
 * item asks the server for the card at the same time as it waits for them,
 * and only then talks to the element.
 */

import type { JantShareDialog } from "./components/jant-share-dialog.js";
import { ensureShare } from "./lazy-entries.js";
import { publicPath } from "./runtime-paths.js";
import { showToast } from "./toast.js";

async function fetchShareCard(postId: string): Promise<string> {
  const response = await fetch(
    publicPath(`/_/share-card/${encodeURIComponent(postId)}`),
  );
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

async function fetchWanderShareCard(
  threadIds: string[],
  lang?: string,
): Promise<string> {
  const response = await fetch(publicPath("/_/share-wander"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      threadIds,
      ...(lang ? { lang } : {}),
    }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

let styles: Promise<void> | undefined;
let stylesFailed = false;

/**
 * Link the share stylesheet, which `<html data-share-stylesheet>` names, and
 * resolve once it has loaded. A load that fails is forgotten, so the next
 * call links it again, after fetching it past the browser's cache.
 *
 * Linked with CORS, so the page can read its rules when `ASSET_BASE_URL`
 * puts it on another origin. snapdom paints a `::before` or `::after` only
 * when a stylesheet it can read has one, and the card's are all in this
 * sheet: read none, and the picture loses the fade where the summary stops,
 * the Thread's rail, and the dash before a source. The asset host already
 * answers with CORS, which the module scripts beside this sheet need.
 *
 * The fetch on a retry is for a copy cached without CORS. An asset host like
 * R2 sends `Access-Control-Allow-Origin` only to a request that carries an
 * `Origin`, without `Vary: Origin`, and the sheet is cached as immutable. A
 * browser that once linked it without CORS, as Jant did before, keeps a copy
 * Chromium will not hand to a CORS request, and every load fails until the
 * fetch replaces that copy with one that carries the header.
 */
function ensureShareStyles(): Promise<void> {
  return (styles ??= loadShareStyles().catch((error: unknown) => {
    styles = undefined;
    stylesFailed = true;
    throw error;
  }));
}

async function loadShareStyles(): Promise<void> {
  const href = document.documentElement.dataset.shareStylesheet;
  if (!href) return;
  // The cache keeps the new copy once its body has been read. A failure here
  // leaves the link below to fail and report it.
  if (stylesFailed) {
    await fetch(href, { cache: "reload" })
      .then((response) => response.blob())
      .catch(() => {});
  }
  await new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.crossOrigin = "anonymous";
    link.href = href;
    link.addEventListener("load", () => resolve(), { once: true });
    link.addEventListener(
      "error",
      () => {
        link.remove();
        reject(new Error(`Could not load ${href}`));
      },
      { once: true },
    );
    document.head.appendChild(link);
  });
}

/** Wait for the bundle and the stylesheet, and return what failed. */
async function settleShareLoads(): Promise<unknown[]> {
  const results = await Promise.allSettled([
    ensureShare(),
    ensureShareStyles(),
  ]);
  return results.flatMap((result) =>
    result.status === "rejected" ? [result.reason] : [],
  );
}

/**
 * Load the share bundle and its styles, trying once more what fails: a
 * dropped request is the usual cause, and both loads forget a failure. Both
 * settle before the retry, so neither is still on its first try.
 *
 * @returns Whether both loaded
 */
async function loadShare(): Promise<boolean> {
  let failures = await settleShareLoads();
  if (failures.length > 0) {
    // eslint-disable-next-line no-console -- the toast names no cause; the console keeps it
    console.warn("[jant] share: loading failed, trying again", ...failures);
    failures = await settleShareLoads();
  }
  if (failures.length > 0) {
    // eslint-disable-next-line no-console -- the toast names no cause; the console keeps it
    console.error("[jant] share: could not load", ...failures);
    return false;
  }
  return true;
}

/**
 * Start loading the share bundle and its styles, so the dialog opens without
 * waiting for them. Out of the way of the menu's first frame; a failure is
 * left for {@link openShareImage} to retry and report.
 */
export function warmShareImage(): void {
  setTimeout(() => {
    ensureShare().catch(() => {});
    ensureShareStyles().catch(() => {});
  }, 0);
}

/**
 * Show the share dialog for any card the server renders.
 *
 * @param fetchCard - Fetches the card's markup; asked again on "Try again"
 * @param returnFocus - Element to focus again when the dialog closes
 *
 * @example
 * ```ts
 * void openShareDialog(() => fetch(url).then((r) => r.text()), button);
 * ```
 */
export async function openShareDialog(
  fetchCard: () => Promise<string>,
  returnFocus?: HTMLElement | null,
): Promise<void> {
  // The first card is asked for now, alongside the bundle; "Try again" in
  // the dialog asks again.
  let first: Promise<string> | null = fetchCard();
  first.catch(() => {});
  const loadCard = () => {
    const card = first ?? fetchCard();
    first = null;
    return card;
  };

  if (!(await loadShare())) {
    showToast(
      "Could not open sharing. Check your connection and try again.",
      "error",
    );
    return;
  }
  let dialog = document.querySelector<JantShareDialog>("jant-share-dialog");
  if (!dialog) {
    dialog = document.createElement("jant-share-dialog") as JantShareDialog;
    document.body.appendChild(dialog);
  }
  await dialog.open(loadCard, returnFocus ?? null);
}

/**
 * Show the share dialog for a post.
 *
 * @param postId - TypeID of the post to share
 * @param returnFocus - Element to focus again when the dialog closes
 */
export async function openShareImage(
  postId: string,
  returnFocus?: HTMLElement | null,
): Promise<void> {
  await openShareDialog(() => fetchShareCard(postId), returnFocus);
}

/**
 * Show the share dialog for the walked `/wander` trail.
 *
 * @param threadIds - Ordered post TypeIDs walked on `/wander`
 * @param options - Optional view language and focus return target
 */
export async function openWanderShareImage(
  threadIds: string[],
  options?: { lang?: string; returnFocus?: HTMLElement | null },
): Promise<void> {
  await openShareDialog(
    () => fetchWanderShareCard(threadIds, options?.lang),
    options?.returnFocus,
  );
}
