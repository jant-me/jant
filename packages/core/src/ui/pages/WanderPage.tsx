/**
 * Wander Page
 *
 * Left-aligned reading stream ordered by semantic connection across time:
 * - Opens with 3 semantically connected posts (or anchor + 3 when entered via
 *   `?from=`) joined by tall fading hairlines and time-gap notes.
 * - Long posts dissolve smoothly at the bottom via `mask-image` and expand
 *   in-place with `Read more ↓`.
 * - Ends with `Keep wandering ↓` (+3) and `Shuffle`.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../i18n/context.js";
import type { WanderPageProps, WanderStopView } from "../../types.js";
import { toPublicPath } from "../../lib/url.js";
import { TimelineFeedItem } from "../feed/TimelineFeed.js";

function FootprintsIcon({ class: className = "" }: { class?: string }) {
  return (
    <svg
      class={className}
      xmlns="http://www.w3.org/2000/svg"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
      <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
      <path d="M16 17h4" />
      <path d="M4 13h4" />
    </svg>
  );
}

function ShuffleIcon({ class: className = "" }: { class?: string }) {
  return (
    <svg
      class={className}
      xmlns="http://www.w3.org/2000/svg"
      width="13"
      height="13"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="m18 14 4 4-4 4" />
      <path d="m18 2 4 4-4 4" />
      <path d="M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22" />
      <path d="M2 6h1.972a4 4 0 0 1 3.6 2.2" />
      <path d="M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45" />
    </svg>
  );
}

function ArrowDownIcon({ class: className = "" }: { class?: string }) {
  return (
    <svg
      class={className}
      xmlns="http://www.w3.org/2000/svg"
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  );
}

export const WanderWalkStops: FC<{
  stops: WanderStopView[];
  animateEnter?: boolean;
}> = ({ stops, animateEnter = false }) => {
  const { i18n } = useLingui();
  const onThisDayLabel = i18n._(
    msg({
      message: "On this day",
      comment:
        "@context: Quiet label when a wander post was written on the same date in an earlier year",
    }),
  );

  return (
    <>
      {stops.map((stop) => (
        <article
          key={stop.threadId}
          class={`wander-stop${animateEnter ? " wander-stop-enter" : ""}`}
          data-wander-stop={stop.threadId}
        >
          {stop.gapLabel && (
            <div class="wander-connector" aria-hidden="true">
              <span class="wander-connector-line wander-connector-line-top" />
              <span class="wander-connector-label">
                <FootprintsIcon class="wander-connector-icon" />
                <span class="wander-connector-gap">{stop.gapLabel}</span>
              </span>
              <span class="wander-connector-line wander-connector-line-bottom" />
            </div>
          )}

          {stop.isOnThisDay && (
            <div class="wander-stop-meta">
              <span class="wander-otd-mark" aria-hidden="true" />
              <span class="wander-otd-label">{onThisDayLabel}</span>
            </div>
          )}

          <div class="wander-stop-card">
            <TimelineFeedItem
              item={stop.item}
              display={{ expandInPlace: true }}
            />
          </div>
        </article>
      ))}
    </>
  );
};

export const WanderPage: FC<WanderPageProps> = ({
  walk,
  isAuthenticated,
  viewLang,
  basePath,
}) => {
  const { i18n } = useLingui();
  const settingsHref = toPublicPath("/settings/wander", basePath);

  const wanderTitle = i18n._(
    msg({
      message: "Wander",
      comment: "@context: Page heading for the Wander page",
    }),
  );
  const shuffleLabel = i18n._(
    msg({
      message: "Shuffle",
      comment:
        "@context: Control to jump to a fresh unrelated 3-post walk on /wander",
    }),
  );
  const shuffleTitle = i18n._(
    msg({
      message: "Jump to another topic (R)",
      comment: "@context: Tooltip for the Shuffle control on the Wander page",
    }),
  );
  const continueLabel = i18n._(
    msg({
      message: "Keep wandering",
      comment:
        "@context: Control at the bottom of /wander to load the next 3 semantically connected posts",
    }),
  );
  const endLabel = i18n._(
    msg({
      message: "End of this thread.",
      comment:
        "@context: Quiet note at the bottom of /wander when no more unseen connected posts remain",
    }),
  );

  return (
    <div class="wander-page" data-wander-page data-wander-lang={viewLang ?? ""}>
      <header class="wander-eyebrow">
        <h1 class="wander-eyebrow-title">{wanderTitle}</h1>
        {walk && (
          <button
            type="button"
            class="wander-eyebrow-action"
            data-wander-shuffle
            title={shuffleTitle}
          >
            <ShuffleIcon class="wander-icon wander-icon-shuffle" />
            <span>{shuffleLabel}</span>
          </button>
        )}
      </header>

      {!walk ? (
        <div class="wander-empty">
          <p class="wander-empty-copy">
            {i18n._(
              msg({
                message:
                  "Not enough indexed posts to wander yet. Check back as the archive grows.",
                comment:
                  "@context: Empty state shown on /wander when too few posts are indexed",
              }),
            )}
          </p>
          {isAuthenticated && (
            <p class="wander-empty-hint">
              <a href={settingsHref} class="wander-empty-link">
                {i18n._(
                  msg({
                    message: "Check semantic index in Settings",
                    comment:
                      "@context: Link from empty Wander state to Wander settings for the signed-in author",
                  }),
                )}
              </a>
            </p>
          )}
        </div>
      ) : (
        <>
          <div class="wander-stream" data-wander-trail>
            <WanderWalkStops stops={walk.stops} />
          </div>

          <footer class="wander-footer" data-wander-footer>
            <span
              class="wander-connector-line wander-connector-line-top wander-footer-stem"
              aria-hidden="true"
            />
            <p
              class="wander-end-note"
              data-wander-end-note
              hidden={walk.hasMore}
            >
              {endLabel}
            </p>
            <div class="wander-footer-actions">
              <button
                type="button"
                class="wander-pill wander-pill-primary"
                data-wander-continue
                hidden={!walk.hasMore}
              >
                <span>{continueLabel}</span>
                <ArrowDownIcon class="wander-icon wander-icon-down" />
              </button>
              <button
                type="button"
                class="wander-pill wander-pill-quiet"
                data-wander-shuffle
                title={shuffleTitle}
              >
                <ShuffleIcon class="wander-icon wander-icon-shuffle" />
                <span>{shuffleLabel}</span>
              </button>
            </div>
          </footer>
        </>
      )}
    </div>
  );
};
