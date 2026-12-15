/**
 * "Share as image" on the publishing stats page.
 *
 * The button carries the address of the year's card
 * (`data-publishing-share`); the dialog and snapdom start loading when the
 * pointer or focus reaches it, so a click has little left to wait for.
 */

import { openShareDialog, warmShareImage } from "./share-launch.js";

const SELECTOR = "[data-publishing-share]";

async function fetchCard(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

let warmed = false;

function warm(event: Event): void {
  if (warmed || !(event.target instanceof globalThis.Element)) return;
  if (!event.target.closest(SELECTOR)) return;
  warmed = true;
  warmShareImage();
}

document.addEventListener("pointerover", warm);
document.addEventListener("focusin", warm);
document.addEventListener("click", (event) => {
  if (!(event.target instanceof globalThis.Element)) return;
  const button = event.target.closest<HTMLElement>(SELECTOR);
  const url = button?.dataset.publishingShare;
  if (!button || !url) return;
  void openShareDialog(() => fetchCard(url), button);
});
