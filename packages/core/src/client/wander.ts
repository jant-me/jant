/**
 * Wander Page Interactivity
 *
 * Vertical downward-growing semantic walk with side-by-side full-card forks:
 * - Starts with 1 opening stop + 2 full rendered Jant cards side-by-side below.
 * - Clicking either card (or pressing 1 / 2) dims the unchosen card, unfolds
 *   the chosen post below a time-gap connector into the left-aligned trail,
 *   and deals 2 fresh full-card forks beneath it.
 * - `Other paths` refreshes just the 2 fork cards for the current stop.
 * - Top eyebrow quietly grows into clickable YYYY.MM trail breadcrumbs.
 * - `Shuffle` / `Somewhere else` (or `R`) cross-fades to a fresh opening stop.
 * - Pivots in place when the reader triggers `Wander from here` from a post's menu.
 */

import { hydratePartial } from "./hydrate-partial.js";
import { openWanderShareImage, warmShareImage } from "./share-launch.js";

const SEEN_STORAGE_KEY = "jant:wander:seen";
const MAX_SEEN = 80;

interface WanderStepResponse {
  threadId: string | null;
  trailDateLabel: string | null;
  openingMetaLabel: string | null;
  stopHtml: string;
  forksHtml: string;
  forkCount: number;
}

interface WanderForksResponse {
  forksHtml: string;
  forkCount: number;
}

function readSeen(): string[] {
  try {
    const raw = window.sessionStorage.getItem(SEEN_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((v): v is string => typeof v === "string");
  } catch {
    return [];
  }
}

function writeSeen(ids: string[]): void {
  try {
    const unique: string[] = [];
    const set = new Set<string>();
    for (let i = ids.length - 1; i >= 0; i -= 1) {
      const id = ids[i];
      if (!id || set.has(id)) continue;
      set.add(id);
      unique.unshift(id);
      if (unique.length >= MAX_SEEN) break;
    }
    window.sessionStorage.setItem(SEEN_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function recordSeen(id: string): void {
  if (!id) return;
  writeSeen([...readSeen(), id]);
}

function isEditableTarget(target: globalThis.EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function parseElements(html: string): HTMLElement[] {
  const tpl = document.createElement("template");
  tpl.innerHTML = html.trim();
  return [...tpl.content.children].filter(
    (el): el is HTMLElement => el instanceof HTMLElement,
  );
}

function syncFadeClamps(scope: HTMLElement): void {
  scope
    .querySelectorAll<HTMLElement>("[data-note-clamp][data-fade-clamp]")
    .forEach((body) => {
      if (body.scrollHeight <= body.clientHeight + 24) {
        body.removeAttribute("data-note-clamp");
        const article = body.closest<HTMLElement>("article[data-post]");
        const expandLink = article?.querySelector<HTMLElement>(
          "a[data-note-expand]",
        );
        if (expandLink) expandLink.hidden = true;
      }
    });
}

function syncForkCardOverflows(scope: HTMLElement): void {
  scope
    .querySelectorAll<HTMLElement>("[data-wander-fork-body]")
    .forEach((body) => {
      const overflows = body.scrollHeight > body.clientHeight + 12;
      body.dataset.forkOverflow = overflows ? "1" : "0";
    });
}

function initWanderPage(): void {
  const root = document.querySelector<HTMLElement>("[data-wander-page]");
  if (!root || root.dataset.wanderBound === "1") return;
  root.dataset.wanderBound = "1";

  const trail = root.querySelector<HTMLElement>("[data-wander-trail]");
  const forksSlot = root.querySelector<HTMLElement>("[data-wander-forks-slot]");
  const breadcrumb = root.querySelector<HTMLElement>(
    "[data-wander-breadcrumb]",
  );
  if (!trail || !forksSlot) return;

  const rootEl = root;
  const trailEl = trail;
  const forksSlotEl = forksSlot;
  const lang = rootEl.dataset.wanderLang ?? "";
  const apiPrefix = (
    document.documentElement.dataset.sitePathPrefix || ""
  ).replace(/\/+$/, "");

  let busy = false;
  let shareWarmed = false;
  // Track fork IDs already skipped on the current stop so "Other paths" deals fresh cards.
  const skippedForksForStop = new Set<string>();

  let seenObserver: globalThis.IntersectionObserver | null = null;
  if (typeof globalThis.IntersectionObserver !== "undefined") {
    seenObserver = new globalThis.IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const id = el.dataset.wanderStop;
          if (id) recordSeen(id);
          seenObserver?.unobserve(el);
        }
      },
      { threshold: 0.35 },
    );
  }

  function getStops(): HTMLElement[] {
    return [...trailEl.querySelectorAll<HTMLElement>("[data-wander-stop]")];
  }

  function getCurrentForkIds(): string[] {
    return [
      ...forksSlotEl.querySelectorAll<HTMLElement>("[data-wander-fork-card]"),
    ]
      .map((el) => el.dataset.wanderForkCard ?? "")
      .filter(Boolean);
  }

  function observeStops(stops: HTMLElement[]): void {
    stops.forEach((stop) => {
      syncFadeClamps(stop);
      if (seenObserver) {
        seenObserver.observe(stop);
      } else if (stop.dataset.wanderStop) {
        recordSeen(stop.dataset.wanderStop);
      }
    });
  }

  function hydrateForksSlot(nodes: HTMLElement[]): void {
    forksSlotEl.replaceChildren(...nodes);
    nodes.forEach((el) => hydratePartial(el));
    // Measure overflow after layout settles (and once images/fonts settle).
    window.requestAnimationFrame(() => syncForkCardOverflows(forksSlotEl));
  }

  function renderBreadcrumb(): void {
    if (!breadcrumb) return;
    const stops = getStops();
    if (stops.length === 0) {
      breadcrumb.hidden = true;
      return;
    }

    if (stops.length === 1) {
      const only = stops[0];
      const isOtd = only?.dataset.wanderOtd === "1";
      if (!isOtd) {
        breadcrumb.hidden = true;
        breadcrumb.replaceChildren();
        return;
      }
      breadcrumb.hidden = false;
      const dot = document.createElement("span");
      dot.className = "wander-trail-dot wander-trail-dot-otd";
      dot.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.className = "wander-trail-origin";
      label.textContent = only?.dataset.wanderOpeningMeta || "";
      breadcrumb.replaceChildren(dot, label);
      return;
    }

    breadcrumb.hidden = false;

    const frag = document.createDocumentFragment();
    const visibleStops = stops.length > 6 ? stops.slice(-6) : stops;
    if (stops.length > 6) {
      const ellipsis = document.createElement("span");
      ellipsis.className = "wander-trail-sep";
      ellipsis.setAttribute("aria-hidden", "true");
      ellipsis.textContent = "…";
      frag.appendChild(ellipsis);
    }

    visibleStops.forEach((stop, idx) => {
      const isLast = idx === visibleStops.length - 1;
      const stopId = stop.dataset.wanderStop ?? "";
      const dateLabel = stop.dataset.wanderTrailDate || "•";

      if (idx > 0 || stops.length > 6) {
        const sep = document.createElement("span");
        sep.className = "wander-trail-sep";
        sep.setAttribute("aria-hidden", "true");
        sep.textContent = "→";
        frag.appendChild(sep);
      }

      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `wander-trail-crumb${isLast ? " wander-trail-crumb-current" : ""}`;
      btn.dataset.wanderJump = stopId;
      if (isLast) {
        const dot = document.createElement("span");
        dot.className = "wander-trail-dot";
        dot.setAttribute("aria-hidden", "true");
        btn.appendChild(dot);
      }
      const text = document.createElement("span");
      text.textContent = dateLabel;
      btn.appendChild(text);
      frag.appendChild(btn);
    });

    breadcrumb.replaceChildren(frag);
  }

  function syncShareButton(): void {
    const shareBar = rootEl.querySelector<HTMLElement>(
      "[data-wander-share-bar]",
    );
    if (!shareBar) return;
    const count = getStops().length;
    const canShare = count >= 2;
    shareBar.hidden = !canShare;
    const countEl = shareBar.querySelector<HTMLElement>(
      "[data-wander-share-count]",
    );
    if (countEl) {
      const tpl = countEl.dataset.template || "__COUNT__ stops";
      countEl.textContent = tpl.replace("__COUNT__", String(count));
    }
    if (canShare && !shareWarmed) {
      shareWarmed = true;
      warmShareImage();
    }
  }

  function setBusy(state: boolean, activeEl?: HTMLElement | null): void {
    busy = state;
    rootEl
      .querySelectorAll<HTMLButtonElement>(
        "[data-wander-shuffle], [data-wander-share], [data-wander-refresh-forks], [data-wander-alt]",
      )
      .forEach((btn) => {
        btn.disabled = state;
        btn.dataset.loading = state && btn === activeEl ? "1" : "0";
      });
    rootEl
      .querySelectorAll<HTMLElement>("[data-wander-fork-card]")
      .forEach((card) => {
        if (state) {
          card.setAttribute("aria-disabled", "true");
        } else {
          card.removeAttribute("aria-disabled");
        }
        card.dataset.loading = state && card === activeEl ? "1" : "0";
      });
  }

  const initialStops = getStops();
  observeStops(initialStops);
  if (initialStops.length > 1) {
    renderBreadcrumb();
  }
  syncShareButton();
  window.requestAnimationFrame(() => syncForkCardOverflows(forksSlotEl));

  function collectTrailAndAltIds(
    stops: HTMLElement[],
    into: Set<string>,
  ): void {
    for (const s of stops) {
      if (s.dataset.wanderStop) into.add(s.dataset.wanderStop);
      const altEl = s.querySelector<HTMLElement>("[data-wander-alt]");
      if (altEl?.dataset.wanderAlt) into.add(altEl.dataset.wanderAlt);
    }
  }

  async function handleChooseFork(
    targetThreadId: string,
    cardEl?: HTMLElement | null,
  ): Promise<void> {
    if (busy || !targetThreadId) return;
    const stops = getStops();
    const fromThreadId = stops[stops.length - 1]?.dataset.wanderStop;
    if (!fromThreadId) return;

    // Remember the unchosen sibling card so the walked connector offers a
    // quiet one-click way to switch over to "the road not taken".
    const siblingCard = [
      ...forksSlotEl.querySelectorAll<HTMLElement>("[data-wander-fork-card]"),
    ].find((el) => el.dataset.wanderForkCard !== targetThreadId);
    const altId = siblingCard?.dataset.wanderForkCard ?? "";
    const altLabel = siblingCard?.dataset.wanderForkTitle ?? "";

    const exclude = new Set<string>(readSeen());
    collectTrailAndAltIds(stops, exclude);
    if (altId) exclude.add(altId);
    for (const skipped of skippedForksForStop) {
      exclude.add(skipped);
    }
    exclude.delete(targetThreadId);

    const params = new URLSearchParams({
      from: fromThreadId,
      to: targetThreadId,
    });
    if (altId) params.set("alt", altId);
    if (altLabel) params.set("altLabel", altLabel);
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    const reduced = prefersReducedMotion();
    const forksPanel = forksSlotEl.querySelector<HTMLElement>(
      "[data-wander-forks]",
    );
    const chosenCard =
      cardEl ??
      [
        ...forksSlotEl.querySelectorAll<HTMLElement>("[data-wander-fork-card]"),
      ].find((el) => el.dataset.wanderForkCard === targetThreadId) ??
      null;

    if (chosenCard) {
      chosenCard.dataset.chosen = "1";
    }
    if (forksPanel) {
      forksPanel.classList.add("wander-forks-choosing");
    }
    setBusy(true, chosenCard);
    let replaced = false;

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}/api/wander/step?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(140),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as WanderStepResponse;
      const newStops = data.stopHtml ? parseElements(data.stopHtml) : [];
      if (newStops.length === 0) return;

      if (!reduced && forksPanel) {
        forksPanel.classList.add("wander-forks-exiting");
        await waitMs(120);
      }

      skippedForksForStop.clear();

      const frag = document.createDocumentFragment();
      newStops.forEach((el) => frag.appendChild(el));
      trailEl.appendChild(frag);
      newStops.forEach((el) => hydratePartial(el));
      observeStops(newStops);

      const nextForks = data.forksHtml ? parseElements(data.forksHtml) : [];
      hydrateForksSlot(nextForks);
      replaced = true;

      renderBreadcrumb();
      syncShareButton();

      const arrived = newStops[0];
      if (arrived) {
        arrived.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "start",
        });
      }
    } finally {
      if (!replaced) {
        chosenCard?.removeAttribute("data-chosen");
        forksPanel?.classList.remove(
          "wander-forks-choosing",
          "wander-forks-exiting",
        );
      }
      setBusy(false);
    }
  }

  async function handleSwitchAltFork(
    altThreadId: string,
    triggerBtn: HTMLButtonElement,
  ): Promise<void> {
    if (busy || !altThreadId) return;
    const stopEl = triggerBtn.closest<HTMLElement>("[data-wander-stop]");
    if (!stopEl) return;

    const stops = getStops();
    const stopIndex = stops.indexOf(stopEl);
    if (stopIndex <= 0) return;

    const prevStop = stops[stopIndex - 1];
    const fromThreadId = prevStop?.dataset.wanderStop;
    if (!fromThreadId) return;

    const reverseAltId = stopEl.dataset.wanderStop ?? "";
    const reverseAltLabel = stopEl.dataset.wanderStopTitle ?? "";
    const stopsToReplace = stops.slice(stopIndex);

    const exclude = new Set<string>(readSeen());
    collectTrailAndAltIds(stops.slice(0, stopIndex), exclude);
    if (reverseAltId) exclude.add(reverseAltId);
    exclude.delete(altThreadId);

    const params = new URLSearchParams({
      from: fromThreadId,
      to: altThreadId,
    });
    if (reverseAltId && reverseAltId !== altThreadId) {
      params.set("alt", reverseAltId);
      if (reverseAltLabel) params.set("altLabel", reverseAltLabel);
    }
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    const reduced = prefersReducedMotion();
    setBusy(true, triggerBtn);
    if (!reduced) {
      stopsToReplace.forEach((el) => el.classList.add("wander-trail-exiting"));
      forksSlotEl.classList.add("wander-trail-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}/api/wander/step?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(150),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as WanderStepResponse;
      const newStops = data.stopHtml ? parseElements(data.stopHtml) : [];
      if (newStops.length === 0) return;

      skippedForksForStop.clear();
      stopsToReplace.forEach((el) => {
        seenObserver?.unobserve(el);
        el.remove();
      });

      const frag = document.createDocumentFragment();
      newStops.forEach((el) => frag.appendChild(el));
      trailEl.appendChild(frag);
      newStops.forEach((el) => hydratePartial(el));
      observeStops(newStops);

      const nextForks = data.forksHtml ? parseElements(data.forksHtml) : [];
      hydrateForksSlot(nextForks);

      renderBreadcrumb();
      syncShareButton();

      const arrived = newStops[0];
      if (arrived) {
        arrived.scrollIntoView({
          behavior: reduced ? "auto" : "smooth",
          block: "start",
        });
      }
    } finally {
      stopsToReplace.forEach((el) =>
        el.classList.remove("wander-trail-exiting"),
      );
      forksSlotEl.classList.remove("wander-trail-exiting");
      setBusy(false);
    }
  }

  async function handleRefreshForks(
    triggerBtn?: HTMLButtonElement | null,
  ): Promise<void> {
    if (busy) return;
    const stops = getStops();
    const fromThreadId = stops[stops.length - 1]?.dataset.wanderStop;
    if (!fromThreadId) return;

    for (const id of getCurrentForkIds()) {
      skippedForksForStop.add(id);
    }

    const exclude = new Set<string>(readSeen());
    collectTrailAndAltIds(stops, exclude);
    for (const skipped of skippedForksForStop) {
      exclude.add(skipped);
    }

    const params = new URLSearchParams({ from: fromThreadId });
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    const reduced = prefersReducedMotion();
    const forksPanel = forksSlotEl.querySelector<HTMLElement>(
      "[data-wander-forks]",
    );
    const prevHeight = forksSlotEl.offsetHeight;
    if (prevHeight > 0) {
      forksSlotEl.style.minHeight = `${prevHeight}px`;
    }
    setBusy(true, triggerBtn ?? null);
    if (!reduced && forksPanel) {
      forksPanel.classList.add("wander-forks-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}/api/wander/forks?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(130),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as WanderForksResponse;
      if (data.forkCount === 0 && skippedForksForStop.size > 0) {
        // Exhausted unseen forks for this stop — cycle back by clearing skipped set.
        skippedForksForStop.clear();
        const retryParams = new URLSearchParams({ from: fromThreadId });
        const baseExclude = new Set<string>(readSeen());
        collectTrailAndAltIds(stops, baseExclude);
        if (baseExclude.size > 0) {
          retryParams.set("exclude", [...baseExclude].join(","));
        }
        if (lang) retryParams.set("lang", lang);
        const retryRes = await fetch(
          `${apiPrefix}/api/wander/forks?${retryParams.toString()}`,
          { headers: { Accept: "application/json" } },
        );
        if (!retryRes.ok) return;
        const retryData = (await retryRes.json()) as WanderForksResponse;
        const nodes = retryData.forksHtml
          ? parseElements(retryData.forksHtml)
          : [];
        hydrateForksSlot(nodes);
        return;
      }

      const nodes = data.forksHtml ? parseElements(data.forksHtml) : [];
      hydrateForksSlot(nodes);
    } finally {
      forksSlotEl.style.minHeight = "";
      forksPanel?.classList.remove("wander-forks-exiting");
      setBusy(false);
    }
  }

  async function handleResetWalk(
    endpoint: string,
    params: URLSearchParams,
    triggerBtn?: HTMLButtonElement | null,
  ): Promise<void> {
    if (busy) return;
    const stops = getStops();
    const reduced = prefersReducedMotion();

    setBusy(true, triggerBtn ?? rootEl.querySelector("[data-wander-shuffle]"));
    if (!reduced) {
      trailEl.classList.add("wander-trail-exiting");
      forksSlotEl.classList.add("wander-trail-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}${endpoint}?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(150),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as WanderStepResponse;
      const freshStops = data.stopHtml ? parseElements(data.stopHtml) : [];
      if (freshStops.length === 0) return;

      skippedForksForStop.clear();
      stops.forEach((el) => seenObserver?.unobserve(el));
      trailEl.replaceChildren(...freshStops);
      freshStops.forEach((el) => hydratePartial(el));
      observeStops(freshStops);

      const nextForks = data.forksHtml ? parseElements(data.forksHtml) : [];
      hydrateForksSlot(nextForks);

      renderBreadcrumb();
      syncShareButton();

      // Only scroll back to the top if the reader has scrolled down;
      // when already near the top, leave scrollY untouched so the Shuffle
      // button stays pinned under the cursor without jumping.
      if (window.scrollY > 24) {
        window.scrollTo({
          top: 0,
          behavior: reduced ? "auto" : "smooth",
        });
      }
    } finally {
      trailEl.classList.remove("wander-trail-exiting");
      forksSlotEl.classList.remove("wander-trail-exiting");
      setBusy(false);
    }
  }

  async function handleShuffle(
    triggerBtn?: HTMLButtonElement | null,
  ): Promise<void> {
    const stops = getStops();
    const away = stops[0]?.dataset.wanderStop ?? "";
    const seen = readSeen();

    const params = new URLSearchParams();
    if (away) params.set("away", away);
    if (seen.length > 0) params.set("exclude", seen.join(","));
    if (lang) params.set("lang", lang);

    await handleResetWalk("/api/wander/shuffle", params, triggerBtn);
  }

  async function handlePivotFrom(threadId: string): Promise<void> {
    if (!threadId) return;
    const stops = getStops();
    const exclude = new Set<string>(readSeen());
    for (const s of stops) {
      if (s.dataset.wanderStop) exclude.add(s.dataset.wanderStop);
    }
    exclude.delete(threadId);

    const params = new URLSearchParams({ from: threadId });
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    await handleResetWalk("/api/wander/from", params, null);
  }

  document.addEventListener("jant:wander-from", (event) => {
    const detail = (event as CustomEvent<{ threadId?: string }>).detail;
    if (detail?.threadId) {
      void handlePivotFrom(detail.threadId);
    }
  });

  rootEl.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof globalThis.Element)) return;

    const altBtn = target.closest<HTMLButtonElement>("[data-wander-alt]");
    if (altBtn && !busy) {
      const altId = altBtn.dataset.wanderAlt;
      if (altId) void handleSwitchAltFork(altId, altBtn);
      return;
    }

    const refreshBtn = target.closest<HTMLButtonElement>(
      "[data-wander-refresh-forks]",
    );
    if (refreshBtn && !busy) {
      void handleRefreshForks(refreshBtn);
      return;
    }

    const shareEl = target.closest<HTMLButtonElement>("[data-wander-share]");
    if (shareEl && !busy) {
      const threadIds = getStops()
        .map((el) => el.dataset.wanderStop ?? "")
        .filter(Boolean);
      if (threadIds.length > 0) {
        void openWanderShareImage(threadIds, {
          lang: lang || undefined,
          returnFocus: shareEl,
        });
      }
      return;
    }

    const shuffleEl = target.closest<HTMLButtonElement>(
      "[data-wander-shuffle]",
    );
    if (shuffleEl && !busy) {
      void handleShuffle(shuffleEl);
      return;
    }

    const jumpBtn = target.closest<HTMLButtonElement>("[data-wander-jump]");
    if (jumpBtn) {
      const stopId = jumpBtn.dataset.wanderJump;
      const targetStop = getStops().find(
        (el) => el.dataset.wanderStop === stopId,
      );
      if (targetStop) {
        targetStop.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
      return;
    }

    const forkCard = target.closest<HTMLElement>("[data-wander-fork-card]");
    if (forkCard && !busy) {
      if (target.closest("a[href]")) {
        event.preventDefault();
      }
      const toId = forkCard.dataset.wanderForkCard;
      if (toId) void handleChooseFork(toId, forkCard);
    }
  });

  rootEl.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target;
    if (!(target instanceof globalThis.Element)) return;
    const forkCard = target.closest<HTMLElement>("[data-wander-fork-card]");
    if (forkCard && !busy) {
      const toId = forkCard.dataset.wanderForkCard;
      if (toId) {
        event.preventDefault();
        void handleChooseFork(toId, forkCard);
      }
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (document.querySelector("dialog[open]")) return;
    if (busy) return;

    if (event.key === "r" || event.key === "R") {
      event.preventDefault();
      void handleShuffle();
      return;
    }

    if (event.key === "1" || event.key === "2") {
      const cardEl = forksSlotEl.querySelector<HTMLElement>(
        `[data-wander-fork-index="${event.key}"]`,
      );
      const toId = cardEl?.dataset.wanderForkCard;
      if (cardEl && toId) {
        event.preventDefault();
        void handleChooseFork(toId, cardEl);
      }
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initWanderPage, { once: true });
} else {
  initWanderPage();
}
