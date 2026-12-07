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

function ShareTrailIcon({ class: className = "" }: { class?: string }) {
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
      <path d="M12 2v13" />
      <path d="m16 6-4-4-4 4" />
      <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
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

function ArrowRightIcon({ class: className = "" }: { class?: string }) {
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
      <path d="M5 12h14" />
      <path d="m12 5 7 7-7 7" />
    </svg>
  );
}

function ConnectorBranchSvg() {
  return (
    <svg
      class="wander-connector-branch-svg"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 25 22"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <path
        class="wander-connector-branch-path"
        d="M 0.75 0 Q 0.75 18 15.75 18 L 21 18"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  );
}

function ConnectorTipSvg() {
  return (
    <svg
      class="wander-connector-tip"
      xmlns="http://www.w3.org/2000/svg"
      width="9"
      height="6"
      viewBox="0 0 9 6"
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M 1 1 L 4.5 4.5 L 8 1"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
  );
}

function ForkElbowSvg() {
  return (
    <svg
      class="wander-fork-elbow-svg"
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 25 38"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
    >
      <path
        class="wander-fork-elbow-stem"
        d="M 0.75 0 L 0.75 20"
        stroke="currentColor"
        stroke-width="1.5"
        vector-effect="non-scaling-stroke"
      />
      <path
        class="wander-fork-elbow-arm"
        d="M 0.75 20 Q 0.75 37 17.75 37 L 25 37"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-linecap="round"
        vector-effect="non-scaling-stroke"
      />
    </svg>
  );
}

export const WanderWalkStops: FC<{
  stops: WanderStopView[];
  animateEnter?: boolean;
}> = ({ stops, animateEnter = false }) => {
  const { i18n } = useLingui();
  const switchBranchFallback = i18n._(
    msg({
      message: "Try the other branch",
      comment:
        "@context: Fallback label on a walked /wander connector to switch to the unchosen sibling post when it has no title",
    }),
  );

  return (
    <>
      {stops.map((stop) => {
        const altLinkLabel = stop.altFork?.label
          ? i18n._(
              msg({
                message: "Or: {title}",
                comment:
                  "@context: Quiet inline link on a walked /wander connector showing the unchosen sibling post so the reader can switch directly to it",
              }),
              { title: stop.altFork.label },
            )
          : switchBranchFallback;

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
                <div class="wander-connector-label">
                  <span class="wander-connector-dot" aria-hidden="true" />
                  <span class="wander-connector-gap">{stop.gapLabel}</span>
                </div>
                {stop.altFork && (
                  <div class="wander-connector-alt-wrap">
                    <ConnectorBranchSvg />
                    <button
                      type="button"
                      class="wander-connector-alt"
                      data-wander-alt={stop.altFork.threadId}
                      title={altLinkLabel}
                    >
                      <span class="wander-connector-alt-title">
                        {altLinkLabel}
                      </span>
                      <ArrowRightIcon class="wander-connector-alt-arrow" />
                    </button>
                  </div>
                )}
                <ConnectorTipSvg />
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

  const refreshForksLabel = i18n._(
    msg({
      message: "Refresh",
      comment:
        "@context: Quiet button above the 2 semantic fork cards on /wander to deal two different next candidates",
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
          <div class="wander-forks-header">
            <span class="wander-forks-heading">{nextHeading}</span>
            <button
              type="button"
              class="wander-forks-quiet-btn"
              data-wander-refresh-forks
            >
              <RefreshIcon class="wander-icon wander-icon-refresh" />
              <span>{refreshForksLabel}</span>
            </button>
          </div>

          <div
            class={`wander-fork-grid${forks.length === 1 ? " wander-fork-grid-single" : ""}`}
          >
            {forks.map((fork, index) => {
              return (
                <div
                  key={fork.threadId}
                  role="button"
                  tabindex={0}
                  class="wander-fork-card"
                  data-wander-fork-card={fork.threadId}
                  data-wander-fork-index={String(index + 1)}
                  data-wander-fork-title={fork.shortLabel}
                >
                  <ForkElbowSvg />
                  <div class="wander-fork-card-head">
                    <span class="wander-fork-gap">{fork.gapLabel}</span>
                    <ArrowRightIcon class="wander-fork-arrow" />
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
  const shareLabel = i18n._(
    msg({
      message: "Share as image",
      comment:
        "@context: Control at the bottom of /wander to export the walked trail as a shareable image",
    }),
  );
  const shareTitle = i18n._(
    msg({
      message: "Share this trail as an image",
      comment: "@context: Tooltip for the Share trail button on /wander",
    }),
  );
  const stopCountTemplate = i18n._(
    msg({
      message: "{count} stops",
      comment:
        "@context: Quiet stop count beside the bottom Share button on /wander",
    }),
    { count: "__COUNT__" },
  );
  const stopCountText = walk
    ? stopCountTemplate.replace("__COUNT__", String(walk.stops.length))
    : "";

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
          <footer
            class="wander-trail-share"
            data-wander-share-bar
            hidden={walk.stops.length < 2}
          >
            <span
              class="wander-trail-share-count"
              data-wander-share-count
              data-template={stopCountTemplate}
            >
              {stopCountText}
            </span>
            <button
              type="button"
              class="wander-eyebrow-action"
              data-wander-share
              title={shareTitle}
            >
              <ShareTrailIcon class="wander-icon wander-icon-share" />
              <span>{shareLabel}</span>
            </button>
          </footer>
        </>
      )}
    </div>
  );
};
