/**
 * Wander Page Interactivity
 *
 * Vertical semantic walk:
 * - Records each stop into `sessionStorage` only once it scrolls into view.
 * - Gently eases lower stops into focus as the reader scrolls down to them.
 * - `Keep wandering` appends the next 3 semantically connected stops in place.
 * - `Shuffle` (or `R`) cross-fades to a fresh 3-post walk from another corner.
 * - Pivots in place when the reader triggers `Wander` from a post's menu.
 */

import { hydratePartial } from "./hydrate-partial.js";

const SEEN_STORAGE_KEY = "jant:wander:seen";
const MAX_SEEN = 80;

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

function initWanderPage(): void {
  const root = document.querySelector<HTMLElement>("[data-wander-page]");
  if (!root || root.dataset.wanderBound === "1") return;
  root.dataset.wanderBound = "1";

  const trail = root.querySelector<HTMLElement>("[data-wander-trail]");
  const continueBtn = root.querySelector<HTMLButtonElement>(
    "[data-wander-continue]",
  );
  const endNote = root.querySelector<HTMLElement>("[data-wander-end-note]");
  if (!trail) return;

  const rootEl = root;
  const trailEl = trail;
  const lang = rootEl.dataset.wanderLang ?? "";
  const apiPrefix = (
    document.documentElement.dataset.sitePathPrefix || ""
  ).replace(/\/+$/, "");

  let busy = false;

  // Record stops as seen only when they actually enter the viewport.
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

  // Gently ease stops into crisp focus as the reader scrolls toward them.
  let revealObserver: globalThis.IntersectionObserver | null = null;
  if (
    typeof globalThis.IntersectionObserver !== "undefined" &&
    !prefersReducedMotion()
  ) {
    revealObserver = new globalThis.IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          el.classList.remove("wander-stop-await");
          el.classList.add("wander-stop-arrived");
          revealObserver?.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -6% 0px", threshold: 0.04 },
    );
  }

  function getStops(): HTMLElement[] {
    return [...trailEl.querySelectorAll<HTMLElement>("[data-wander-stop]")];
  }

  function observeStops(stops: HTMLElement[], skipFirstReveal = false): void {
    stops.forEach((stop, index) => {
      syncFadeClamps(stop);
      if (seenObserver) {
        seenObserver.observe(stop);
      } else if (stop.dataset.wanderStop) {
        recordSeen(stop.dataset.wanderStop);
      }
      // Keep the very first visible stop instant; ease subsequent stops in as
      // the reader scrolls down toward them.
      if (revealObserver && !(skipFirstReveal && index === 0)) {
        const rect = stop.getBoundingClientRect();
        if (rect.top > window.innerHeight * 0.85) {
          stop.classList.add("wander-stop-await");
          revealObserver.observe(stop);
        }
      }
    });
  }

  function setHasMore(hasMore: boolean): void {
    if (continueBtn) continueBtn.hidden = !hasMore;
    if (endNote) endNote.hidden = hasMore;
  }

  function setBusy(state: boolean, activeBtn?: HTMLButtonElement | null): void {
    busy = state;
    rootEl
      .querySelectorAll<HTMLButtonElement>(
        "[data-wander-shuffle], [data-wander-continue]",
      )
      .forEach((btn) => {
        btn.disabled = state;
        btn.dataset.loading = state && btn === activeBtn ? "1" : "0";
      });
  }

  observeStops(getStops(), true);

  async function handleContinue(
    triggerBtn?: HTMLButtonElement | null,
  ): Promise<void> {
    if (busy) return;
    const stops = getStops();
    const lastId = stops[stops.length - 1]?.dataset.wanderStop;
    if (!lastId) return;

    const exclude = new Set<string>(readSeen());
    for (const s of stops) {
      if (s.dataset.wanderStop) exclude.add(s.dataset.wanderStop);
    }

    const params = new URLSearchParams({ from: lastId });
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    setBusy(true, triggerBtn ?? continueBtn);
    try {
      const res = await fetch(
        `${apiPrefix}/api/wander/continue?${params.toString()}`,
        {
          headers: { Accept: "application/json" },
        },
      );
      if (!res.ok) return;
      const data = (await res.json()) as {
        lastThreadId: string | null;
        hasMore: boolean;
        html: string;
      };
      const newStops = data.html ? parseElements(data.html) : [];
      if (newStops.length > 0) {
        const frag = document.createDocumentFragment();
        newStops.forEach((el) => frag.appendChild(el));
        trailEl.appendChild(frag);
        newStops.forEach((el) => hydratePartial(el));
        observeStops(newStops, true);
      }
      setHasMore(Boolean(data.hasMore) && newStops.length > 0);
    } finally {
      setBusy(false);
    }
  }

  async function handleShuffle(
    triggerBtn?: HTMLButtonElement | null,
  ): Promise<void> {
    if (busy) return;
    const stops = getStops();
    const away = stops[0]?.dataset.wanderStop ?? "";
    const seen = readSeen();

    const params = new URLSearchParams();
    if (away) params.set("away", away);
    if (seen.length > 0) params.set("exclude", seen.join(","));
    if (lang) params.set("lang", lang);

    const reduced = prefersReducedMotion();
    setBusy(true, triggerBtn ?? rootEl.querySelector("[data-wander-shuffle]"));
    if (!reduced) {
      trailEl.classList.add("wander-trail-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}/api/wander/shuffle?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(150),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as {
        lastThreadId: string | null;
        hasMore: boolean;
        html: string;
      };
      const freshStops = data.html ? parseElements(data.html) : [];
      if (freshStops.length === 0) return;

      stops.forEach((el) => {
        seenObserver?.unobserve(el);
        revealObserver?.unobserve(el);
      });
      trailEl.replaceChildren(...freshStops);
      freshStops.forEach((el) => hydratePartial(el));
      observeStops(freshStops, true);
      setHasMore(Boolean(data.hasMore));

      rootEl.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    } finally {
      trailEl.classList.remove("wander-trail-exiting");
      setBusy(false);
    }
  }

  async function handlePivotFrom(threadId: string): Promise<void> {
    if (busy || !threadId) return;
    const stops = getStops();
    const exclude = new Set<string>(readSeen());
    for (const s of stops) {
      if (s.dataset.wanderStop) exclude.add(s.dataset.wanderStop);
    }
    exclude.delete(threadId);

    const params = new URLSearchParams({ from: threadId });
    if (exclude.size > 0) params.set("exclude", [...exclude].join(","));
    if (lang) params.set("lang", lang);

    const reduced = prefersReducedMotion();
    setBusy(true);
    if (!reduced) {
      trailEl.classList.add("wander-trail-exiting");
    }

    try {
      const [res] = await Promise.all([
        fetch(`${apiPrefix}/api/wander/from?${params.toString()}`, {
          headers: { Accept: "application/json" },
        }),
        reduced ? Promise.resolve() : waitMs(150),
      ]);
      if (!res.ok) return;
      const data = (await res.json()) as {
        lastThreadId: string | null;
        hasMore: boolean;
        html: string;
      };
      const freshStops = data.html ? parseElements(data.html) : [];
      if (freshStops.length === 0) return;

      stops.forEach((el) => {
        seenObserver?.unobserve(el);
        revealObserver?.unobserve(el);
      });
      trailEl.replaceChildren(...freshStops);
      freshStops.forEach((el) => hydratePartial(el));
      observeStops(freshStops, true);
      setHasMore(Boolean(data.hasMore));

      rootEl.scrollIntoView({
        behavior: reduced ? "auto" : "smooth",
        block: "start",
      });
    } finally {
      trailEl.classList.remove("wander-trail-exiting");
      setBusy(false);
    }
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

    const continueEl = target.closest<HTMLButtonElement>(
      "[data-wander-continue]",
    );
    if (continueEl && !busy) {
      void handleContinue(continueEl);
      return;
    }

    const shuffleEl = target.closest<HTMLButtonElement>(
      "[data-wander-shuffle]",
    );
    if (shuffleEl && !busy) {
      void handleShuffle(shuffleEl);
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) {
      return;
    }
    if (isEditableTarget(event.target)) return;
    if (document.querySelector("dialog[open]")) return;

    if (event.key === "r" || event.key === "R") {
      event.preventDefault();
      void handleShuffle();
    }
  });
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initWanderPage, { once: true });
} else {
  initWanderPage();
}
