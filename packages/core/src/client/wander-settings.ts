/**
 * Wander Settings Batch Indexing Controller
 *
 * Chains POST /api/wander/index-batch requests on `/settings/wander` so large
 * archives index smoothly without hitting Worker request timeouts.
 */

interface IndexBatchResponse {
  processed: number;
  indexed: number;
  failed: number;
  remaining: number;
  neighborsRebuilt: boolean;
  status: {
    totalThreads: number;
    indexedThreads: number;
    pendingThreads: number;
    failedThreads: number;
    lastError: string | null;
  };
}

function initWanderSettings(): void {
  const root = document.querySelector<HTMLElement>("[data-wander-settings]");
  if (!root || root.dataset.wanderSettingsBound === "1") return;
  root.dataset.wanderSettingsBound = "1";

  const indexUrl = root.dataset.wanderIndexUrl;
  if (!indexUrl) return;

  const rootEl = root;
  const endpointUrl = indexUrl;
  const tplIndexing =
    rootEl.dataset.tplIndexing || "Indexing {indexed} of {total} posts…";
  const tplIndexed =
    rootEl.dataset.tplIndexed || "{indexed} of {total} posts indexed.";
  const summary = rootEl.querySelector<HTMLElement>(
    "[data-wander-index-summary]",
  );
  const progress = root.querySelector<HTMLElement>("[data-wander-progress]");
  const fill = root.querySelector<HTMLElement>("[data-wander-progress-fill]");
  const startBtn = root.querySelector<HTMLButtonElement>(
    "[data-wander-index-start]",
  );
  const rebuildBtn = root.querySelector<HTMLButtonElement>(
    "[data-wander-index-rebuild]",
  );

  let running = false;

  function setButtonsDisabled(disabled: boolean): void {
    if (startBtn) startBtn.disabled = disabled;
    if (rebuildBtn) rebuildBtn.disabled = disabled;
  }

  async function runIndexLoop(rebuild: boolean): Promise<void> {
    if (running) return;
    running = true;
    setButtonsDisabled(true);

    let firstBatch = true;
    try {
      while (true) {
        const res = await fetch(endpointUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            limit: 20,
            rebuild: rebuild && firstBatch,
          }),
        });
        firstBatch = false;
        if (!res.ok) {
          throw new Error(`Indexing failed (${res.status})`);
        }
        const data = (await res.json()) as IndexBatchResponse;
        const { indexedThreads, totalThreads, pendingThreads, lastError } =
          data.status;
        const pct =
          totalThreads > 0
            ? Math.min(100, Math.round((indexedThreads / totalThreads) * 100))
            : 100;

        if (summary) {
          const tpl = data.remaining > 0 ? tplIndexing : tplIndexed;
          summary.textContent = tpl
            .replace("{indexed}", String(indexedThreads))
            .replace("{total}", String(totalThreads));
        }
        if (progress) progress.setAttribute("aria-valuenow", String(pct));
        if (fill) fill.style.width = `${pct}%`;

        if (lastError) {
          let errEl = rootEl.querySelector<HTMLElement>(
            "[data-wander-index-error]",
          );
          if (!errEl && progress?.parentElement) {
            errEl = document.createElement("p");
            errEl.className = "text-xs text-destructive";
            errEl.dataset.wanderIndexError = "";
            progress.insertAdjacentElement("afterend", errEl);
          }
          if (errEl) errEl.textContent = lastError;
          break;
        }

        if (data.remaining === 0 || data.processed === 0) {
          if (startBtn && pendingThreads === 0) {
            startBtn.remove();
          }
          break;
        }
      }
    } catch (err) {
      if (summary) {
        summary.textContent =
          err instanceof Error ? err.message : "Indexing failed.";
      }
    } finally {
      running = false;
      setButtonsDisabled(false);
    }
  }

  startBtn?.addEventListener("click", () => {
    void runIndexLoop(false);
  });
  rebuildBtn?.addEventListener("click", () => {
    void runIndexLoop(true);
  });

  if (root.dataset.wanderAutostart === "1") {
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has("autostart")) {
        url.searchParams.delete("autostart");
        window.history.replaceState(null, "", url.pathname + url.search);
      }
    } catch {
      // Ignore URL errors
    }
    void runIndexLoop(false);
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initWanderSettings, {
    once: true,
  });
} else {
  initWanderSettings();
}
