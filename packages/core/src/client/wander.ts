/**
 * Wander Page Interactivity
 *
 * Vertical downward-growing semantic walk with side-by-side full-card forks:
 * - Starts with 1 opening stop + 2 full rendered Jant cards side-by-side below.
 * - Clicking either card (or pressing 1 / 2) dims the unchosen card, unfolds
 *   the chosen post below a time-gap connector into the left-aligned trail,
 *   and deals 2 fresh full-card forks beneath it.
 * - `Other paths` refreshes just the 2 fork cards for the current stop.
 * - Top eyebrow stays quiet, surfacing "On this day · YYYY" only when the opening stop falls on today's date in an earlier year.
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

function removeSeen(ids: Iterable<string>): void {
  const drop = new Set(ids);
  if (drop.size === 0) return;
  const remaining = readSeen().filter((id) => !drop.has(id));
  writeSeen(remaining);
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
  const otdBanner = root.querySelector<HTMLElement>("[data-wander-otd-banner]");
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

  function syncOnThisDayBanner(): void {
    if (!otdBanner) return;
    const first = getStops()[0];
    const isOtd = first?.dataset.wanderOtd === "1";
    const meta = first?.dataset.wanderOpeningMeta || "";
    if (!isOtd || !meta) {
      otdBanner.hidden = true;
      otdBanner.replaceChildren();
      return;
    }
    otdBanner.hidden = false;
    const dot = document.createElement("span");
    dot.className = "wander-otd-dot";
    dot.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "wander-otd-label";
    label.textContent = meta;
    otdBanner.replaceChildren(dot, label);
  }

  function syncShareButton(): void {
    const shareBar = rootEl.querySelector<HTMLElement>(
      "[data-wander-share-bar]",
    );
    if (!shareBar) return;
    const count = getStops().length;
    const canShare = count >= 2;
    shareBar.hidden = !canShare;
    if (canShare && !shareWarmed) {
      shareWarmed = true;
      warmShareImage();
    }
  }

  function syncTrailUrl(mode: "trail" | "clear" = "trail"): void {
    try {
      const url = new URL(window.location.href);
      url.searchParams.delete("from");
      url.searchParams.delete("trail");

      if (mode === "trail") {
        const ids = getStops()
          .map((el) => el.dataset.wanderStop ?? "")
          .filter(Boolean);
        if (ids.length >= 2) {
          url.searchParams.set("trail", ids.join(","));
        } else if (ids.length === 1 && ids[0]) {
          url.searchParams.set("from", ids[0]);
        }
      }

      const next = `${url.pathname}${url.search}${url.hash}`;
      const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      if (next !== current) {
        window.history.replaceState(null, "", next);
      }
    } catch {
      // Ignore History API errors in restricted environments
    }
  }

  function setBusy(state: boolean, activeEl?: HTMLElement | null): void {
    busy = state;
    rootEl
      .querySelectorAll<HTMLButtonElement>(
        "[data-wander-shuffle], [data-wander-share], [data-wander-refresh-forks], [data-wander-repick]",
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
    syncOnThisDayBanner();
  }
  syncShareButton();
  window.requestAnimationFrame(() => syncForkCardOverflows(forksSlotEl));

  function collectTrailIds(stops: HTMLElement[], into: Set<string>): void {
    for (const s of stops) {
      if (s.dataset.wanderStop) into.add(s.dataset.wanderStop);
    }
  }

  function getOriginThreadId(stops: HTMLElement[]): string {
    return stops[0]?.dataset.wanderStop ?? "";
  }

  async function handleChooseFork(
    targetThreadId: string,
    cardEl?: HTMLElement | null,
  ): Promise<void> {
    if (busy || !targetThreadId) return;
    const stops = getStops();
    const fromThreadId = stops[stops.length - 1]?.dataset.wanderStop;
    if (!fromThreadId) return;

    // Give the unchosen sibling card a 1-step cooldown on the next stop's forks;
    // it stays out of `seen` so rewinding with `pick again` can surface it again.
    const siblingCard = [
      ...forksSlotEl.querySelectorAll<HTMLElement>("[data-wander-fork-card]"),
    ].find((el) => el.dataset.wanderForkCard !== targetThreadId);
    const altId = siblingCard?.dataset.wanderForkCard ?? "";

    const exclude = new Set<string>(readSeen());
    collectTrailIds(stops, exclude);
    if (altId) exclude.add(altId);
    for (const skipped of skippedForksForStop) {
      exclude.add(skipped);
    }
    exclude.delete(targetThreadId);

    const params = new URLSearchParams({
      from: fromThreadId,
      to: targetThreadId,
    });
    const originId = getOriginThreadId(stops);
    if (originId) params.set("origin", originId);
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

      syncOnThisDayBanner();
      syncShareButton();
      syncTrailUrl("trail");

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

  async function handleRepickFrom(
    triggerBtn: HTMLButtonElement,
  ): Promise<void> {
    if (busy) return;
    const stopEl = triggerBtn.closest<HTMLElement>("[data-wander-stop]");
    if (!stopEl) return;

    const stops = getStops();
    const stopIndex = stops.indexOf(stopEl);
    if (stopIndex <= 0) return;

    const keptStops = stops.slice(0, stopIndex);
    const stopsToDrop = stops.slice(stopIndex);
    const prevStop = keptStops[keptStops.length - 1];
    const fromThreadId = prevStop?.dataset.wanderStop;
    if (!fromThreadId) return;

    const discardedId = stopEl.dataset.wanderStop ?? "";
    const droppedIds = stopsToDrop
      .map((el) => el.dataset.wanderStop ?? "")
      .filter(Boolean);

    // Build exclusion set using seen minus the dropped stops so discarded stops
    // are skipped on this deal via `skippedForksForStop` (giving fresh choices
    // first) yet can cycle back later if the reader keeps clicking `refresh`.
    const droppedSet = new Set(droppedIds);
    const baseExclude = new Set<string>(
      readSeen().filter((id) => !droppedSet.has(id)),
    );
    collectTrailIds(keptStops, baseExclude);

    const initialExclude = new Set<string>(baseExclude);
    if (discardedId) initialExclude.add(discardedId);

    const originId = getOriginThreadId(keptStops);
    const buildParams = (exclude: Set<string>): URLSearchParams => {
      const p = new URLSearchParams({ from: fromThreadId });
      if (originId && originId !== fromThreadId) p.set("origin", originId);
      if (exclude.size > 0) p.set("exclude", [...exclude].join(","));
      if (lang) p.set("lang", lang);
      return p;
    };

    const reduced = prefersReducedMotion();
    setBusy(true, triggerBtn);
    if (!reduced) {
      stopsToDrop.forEach((el) => el.classList.add("wander-trail-exiting"));
      forksSlotEl.classList.add("wander-trail-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(
          `${apiPrefix}/api/wander/forks?${buildParams(initialExclude).toString()}`,
          { headers: { Accept: "application/json" } },
        ),
        reduced ? Promise.resolve() : waitMs(150),
      ]);
      if (!res.ok) return;
      let data = (await res.json()) as WanderForksResponse;
      let cycledBack = false;

      if (data.forkCount === 0 && discardedId) {
        cycledBack = true;
        const retryRes = await fetch(
          `${apiPrefix}/api/wander/forks?${buildParams(baseExclude).toString()}`,
          { headers: { Accept: "application/json" } },
        );
        if (!retryRes.ok) return;
        data = (await retryRes.json()) as WanderForksResponse;
      }

      removeSeen(droppedIds);
      skippedForksForStop.clear();
      if (discardedId && !cycledBack) {
        skippedForksForStop.add(discardedId);
      }

      stopsToDrop.forEach((el) => {
        seenObserver?.unobserve(el);
        el.remove();
      });

      const nextForks = data.forksHtml ? parseElements(data.forksHtml) : [];
      hydrateForksSlot(nextForks);

      syncOnThisDayBanner();
      syncShareButton();
      syncTrailUrl("trail");

      forksSlotEl.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "nearest",
      });
    } finally {
      stopsToDrop.forEach((el) => el.classList.remove("wander-trail-exiting"));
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
    collectTrailIds(stops, exclude);
    for (const skipped of skippedForksForStop) {
      exclude.add(skipped);
    }

    const originId = getOriginThreadId(stops);
    const params = new URLSearchParams({ from: fromThreadId });
    if (originId && originId !== fromThreadId) params.set("origin", originId);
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
        if (originId && originId !== fromThreadId) {
          retryParams.set("origin", originId);
        }
        const baseExclude = new Set<string>(readSeen());
        collectTrailIds(stops, baseExclude);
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
    urlMode: "trail" | "clear" = "clear",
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

      syncOnThisDayBanner();
      syncShareButton();
      syncTrailUrl(urlMode);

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

    await handleResetWalk("/api/wander/shuffle", params, triggerBtn, "clear");
  }

  async function handlePivotFrom(threadId: string): Promise<void> {
    if (!threadId) return;
    const stops = getStops();
    const exclude = new Set<string>(readSeen());
    collectTrailIds(stops, exclude);
    exclude.delete(threadId);

    const params = new URLSearchParams({ from: threadId });
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    await handleResetWalk("/api/wander/from", params, null, "trail");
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

    const repickBtn = target.closest<HTMLButtonElement>("[data-wander-repick]");
    if (repickBtn && !busy) {
      void handleRepickFrom(repickBtn);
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
