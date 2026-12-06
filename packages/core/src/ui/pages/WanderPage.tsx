/**
 * Wander Page
 *
 * Left-aligned downward-growing semantic walk with full-card forks:
 * - Warm serif `Wander` title + quiet temporal trail subtitle + `Shuffle`.
 * - Renders 1 opening post (long posts softly dissolve via `mask-image` and
 *   expand in-place with `Read more ↓`).
 * - Connects downward with a delicate arrow stem into 2 full rendered Jant
 *   cards resting on Jant's organic paper surface (`--site-feed-card-bg`),
 *   hugging their natural content height side-by-side (and snapping
 *   horizontally on mobile).
 * - Picking either card dissolves the other, unfolds the chosen post into the
 *   main left-aligned trail below a time-gap connector, and deals 2 fresh cards.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../i18n/context.js";
import type {
  WanderForkView,
  WanderPageProps,
  WanderStopView,
} from "../../types.js";
import { toPublicPath } from "../../lib/url.js";
import { TimelineFeedItem } from "../feed/TimelineFeed.js";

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

function RefreshIcon({ class: className = "" }: { class?: string }) {
  return (
    <svg
      class={className}
      xmlns="http://www.w3.org/2000/svg"
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  );
}

function ArrowDownIcon({ class: className = "" }: { class?: string }) {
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
      <path d="M12 5v14" />
      <path d="m19 12-7 7-7-7" />
    </svg>
  );
}

function SplitThreadSvg({ single = false }: { single?: boolean }) {
  if (single) {
    return (
      <div class="wander-split-canvas wander-split-canvas-single">
        <svg
          class="wander-split-svg"
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 100 64"
          preserveAspectRatio="none"
          fill="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient
              id="wander-fork-fade-single"
              gradientUnits="userSpaceOnUse"
              x1="0"
              y1="0"
              x2="0"
              y2="64"
            >
              <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
              <stop offset="35%" stop-color="currentColor" stop-opacity="0.7" />
              <stop offset="100%" stop-color="currentColor" stop-opacity="1" />
            </linearGradient>
          </defs>
          <path
            class="wander-split-base wander-split-base-left"
            d="M 50 0 L 50 64"
            stroke="url(#wander-fork-fade-single)"
            stroke-width="1"
            vector-effect="non-scaling-stroke"
          />
          <path
            class="wander-split-ink wander-split-ink-left"
            d="M 50 0 L 50 64"
            pathLength="100"
            stroke-width="1.35"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <span class="wander-split-node wander-split-node-single" />
      </div>
    );
  }

  return (
    <div class="wander-split-canvas">
      <svg
        class="wander-split-svg"
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 1000 104"
        preserveAspectRatio="none"
        fill="none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient
            id="wander-fork-fade"
            gradientUnits="userSpaceOnUse"
            x1="0"
            y1="0"
            x2="0"
            y2="104"
          >
            <stop offset="0%" stop-color="currentColor" stop-opacity="0" />
            <stop offset="26%" stop-color="currentColor" stop-opacity="0.72" />
            <stop offset="100%" stop-color="currentColor" stop-opacity="1" />
          </linearGradient>
        </defs>
        {/* Resting whisper-thin architectural fork:
            straight trunk into Card 1 (24.4%), smooth rounded-elbow crossbar
            into Card 2 (75.6%) with level horizontal geometry. */}
        <path
          class="wander-split-base wander-split-base-left"
          d="M 244 0 L 244 104"
          stroke="url(#wander-fork-fade)"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
        <path
          class="wander-split-base wander-split-base-right"
          d="M 244 0 L 244 26 Q 244 52 272 52 L 728 52 Q 756 52 756 78 L 756 104"
          stroke="url(#wander-fork-fade)"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
        {/* Active ink-flow overlay drawn on card hover/select */}
        <path
          class="wander-split-ink wander-split-ink-left"
          d="M 244 0 L 244 104"
          pathLength="100"
          stroke-width="1.35"
          vector-effect="non-scaling-stroke"
        />
        <path
          class="wander-split-ink wander-split-ink-right"
          d="M 244 0 L 244 26 Q 244 52 272 52 L 728 52 Q 756 52 756 78 L 756 104"
          pathLength="100"
          stroke-width="1.35"
          vector-effect="non-scaling-stroke"
        />
      </svg>
      <span class="wander-split-node wander-split-node-left" />
      <span class="wander-split-node wander-split-node-right" />
    </div>
  );
}

export const WanderWalkStops: FC<{
  stops: WanderStopView[];
  animateEnter?: boolean;
}> = ({ stops, animateEnter = false }) => {
  const { i18n } = useLingui();
  const otherPathLabel = i18n._(
    msg({
      message: "Other path",
      comment:
        "@context: Quiet inline action on a walked connector in /wander to switch to the unchosen sibling fork",
    }),
  );

  return (
    <>
      {stops.map((stop) => {
        const gapPrefix =
          stop.gapDirection === "earlier"
            ? "←"
            : stop.gapDirection === "later"
              ? "→"
              : null;
        const altTitle = stop.altFork?.label
          ? i18n._(
              msg({
                message: "Switch to: {title}",
                comment:
                  "@context: Tooltip previewing the unchosen post when hovering 'Other path' on a walked /wander connector",
              }),
              { title: stop.altFork.label },
            )
          : otherPathLabel;

        return (
          <article
            key={stop.threadId}
            class={`wander-stop${animateEnter ? " wander-stop-enter" : ""}`}
            data-wander-stop={stop.threadId}
            data-wander-stop-title={stop.shortLabel ?? ""}
            data-wander-trail-date={stop.trailDateLabel ?? ""}
            data-wander-opening-meta={stop.openingMetaLabel ?? ""}
            data-wander-otd={stop.isOnThisDay ? "1" : "0"}
          >
            {stop.gapLabel && (
              <div class="wander-connector">
                <span
                  class="wander-connector-line wander-connector-line-top"
                  aria-hidden="true"
                />
                <div class="wander-connector-label">
                  <span class="wander-connector-gap">
                    {gapPrefix && (
                      <span class="wander-connector-dir" aria-hidden="true">
                        {gapPrefix}
                      </span>
                    )}
                    <span>{stop.gapLabel}</span>
                  </span>
                  {stop.collectionTurnLabel && (
                    <>
                      <span class="wander-connector-sep" aria-hidden="true">
                        ·
                      </span>
                      <span class="wander-connector-turn">
                        {stop.collectionTurnLabel}
                      </span>
                    </>
                  )}
                  {stop.altFork && (
                    <>
                      <span class="wander-connector-sep" aria-hidden="true">
                        ·
                      </span>
                      <button
                        type="button"
                        class="wander-connector-alt"
                        data-wander-alt={stop.altFork.threadId}
                        title={altTitle}
                      >
                        <span>{otherPathLabel}</span>
                        <RefreshIcon class="wander-connector-alt-icon" />
                      </button>
                    </>
                  )}
                </div>
                <span
                  class="wander-connector-line wander-connector-line-bottom"
                  aria-hidden="true"
                />
              </div>
            )}

            <div class="wander-stop-card">
              <TimelineFeedItem
                item={stop.item}
                display={{ expandInPlace: true }}
              />
            </div>
          </article>
        );
      })}
    </>
  );
};

export const WanderForksPanel: FC<{
  forks: WanderForkView[];
  animateEnter?: boolean;
}> = ({ forks, animateEnter = false }) => {
  const { i18n } = useLingui();

  const nextHeading =
    forks.length > 1
      ? i18n._(
          msg({
            message: "Where to next",
            comment:
              "@context: Quiet prompt above the 2 full-card semantic forks on /wander",
          }),
        )
      : i18n._(
          msg({
            message: "Next along this thread",
            comment:
              "@context: Quiet prompt above a single remaining semantic fork on /wander",
          }),
        );

  const wanderFromHereLabel = i18n._(
    msg({
      message: "Wander from here",
      comment:
        "@context: Action label at the bottom of each full-card fork option on /wander",
    }),
  );

  const otherPathsLabel = i18n._(
    msg({
      message: "Other paths",
      comment:
        "@context: Quiet button to deal 2 different semantic fork cards from the current post on /wander",
    }),
  );

  const shuffleLabel = i18n._(
    msg({
      message: "Somewhere else",
      comment:
        "@context: Quiet button in the dead-end state on /wander to jump to an unrelated corner of the archive",
    }),
  );

  const shuffleTitle = i18n._(
    msg({
      message: "Jump to another topic (R)",
      comment: "@context: Tooltip for the Shuffle control on the Wander page",
    }),
  );

  const endLabel = i18n._(
    msg({
      message: "End of this path.",
      comment:
        "@context: Quiet note on /wander when no more unseen connected posts remain",
    }),
  );

  return (
    <section
      class={`wander-forks${animateEnter ? " wander-forks-enter" : ""}`}
      data-wander-forks
      aria-label={nextHeading}
    >
      {forks.length > 0 ? (
        <>
          <div
            class={`wander-forks-bridge${forks.length === 1 ? " wander-forks-bridge-single" : ""}`}
          >
            <SplitThreadSvg single={forks.length === 1} />
            <div class="wander-forks-header">
              <span class="wander-forks-heading">{nextHeading}</span>
              <span class="wander-forks-rule" aria-hidden="true" />
              <button
                type="button"
                class="wander-forks-quiet-btn"
                data-wander-refresh-forks
              >
                <RefreshIcon class="wander-icon wander-icon-refresh" />
                <span>{otherPathsLabel}</span>
              </button>
            </div>
          </div>

          <div
            class={`wander-fork-grid${forks.length === 1 ? " wander-fork-grid-single" : ""}`}
          >
            {forks.map((fork, index) => {
              const gapPrefix =
                fork.gapDirection === "earlier"
                  ? "←"
                  : fork.gapDirection === "later"
                    ? "→"
                    : "·";
              const post = fork.item.post;
              const firstCollection = post.collections[0]?.title ?? null;
              return (
                <div
                  key={fork.threadId}
                  class="wander-fork-card"
                  data-wander-fork-card={fork.threadId}
                  data-wander-fork-title={fork.shortLabel}
                >
                  <div class="wander-fork-card-head">
                    <span class="wander-fork-gap">
                      <span class="wander-fork-dir" aria-hidden="true">
                        {gapPrefix}
                      </span>
                      <span>{fork.gapLabel}</span>
                    </span>
                    <span class="wander-fork-num" aria-hidden="true">
                      {index + 1}
                    </span>
                  </div>

                  <div class="wander-fork-card-body" data-wander-fork-body>
                    <TimelineFeedItem
                      item={fork.item}
                      display={{
                        hideStatusBadges: true,
                        footer: {
                          hideActions: true,
                          hideReply: true,
                          hideTimestamp: true,
                        },
                      }}
                    />
                  </div>

                  <div class="wander-fork-card-foot">
                    <span class="wander-fork-card-meta">
                      <span>{post.publishedAtFormatted}</span>
                      {firstCollection && (
                        <>
                          <span class="wander-fork-meta-dot" aria-hidden="true">
                            ·
                          </span>
                          <span class="wander-fork-meta-col">
                            {firstCollection}
                          </span>
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      class="wander-fork-choose"
                      data-wander-fork={fork.threadId}
                      data-wander-fork-index={String(index + 1)}
                    >
                      <span>{wanderFromHereLabel}</span>
                      <ArrowDownIcon class="wander-fork-arrow" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      ) : (
        <div class="wander-forks-end">
          <p class="wander-end-note">{endLabel}</p>
          <button
            type="button"
            class="wander-eyebrow-action"
            data-wander-shuffle
            title={shuffleTitle}
          >
            <ShuffleIcon class="wander-icon wander-icon-shuffle" />
            <span>{shuffleLabel}</span>
          </button>
        </div>
      )}
    </section>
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
  const firstStop = walk?.stops[0];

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
        "@context: Control to jump to a fresh unrelated starting post on /wander",
    }),
  );
  const shuffleTitle = i18n._(
    msg({
      message: "Jump to another topic (R)",
      comment: "@context: Tooltip for the Shuffle control on the Wander page",
    }),
  );

  return (
    <div
      class="wander-page pt-6"
      data-wander-page
      data-wander-lang={viewLang ?? ""}
    >
      <header class="wander-eyebrow page-intro">
        <div class="wander-eyebrow-top page-intro-title-row">
          <h1 class="page-intro-title">{wanderTitle}</h1>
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
        </div>
        {firstStop && (
          <nav
            class="wander-trail-bar"
            data-wander-breadcrumb
            aria-label={wanderTitle}
            hidden={!firstStop.isOnThisDay}
          >
            {firstStop.isOnThisDay && (
              <>
                <span
                  class="wander-trail-dot wander-trail-dot-otd"
                  aria-hidden="true"
                />
                <span class="wander-trail-origin" data-wander-origin>
                  {firstStop.openingMetaLabel}
                </span>
              </>
            )}
          </nav>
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
          <div class="wander-forks-slot" data-wander-forks-slot>
            <WanderForksPanel forks={walk.forks} />
          </div>
        </>
      )}
    </div>
  );
};
