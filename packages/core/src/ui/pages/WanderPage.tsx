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

function FootprintsTrailSvg({ class: className = "" }: { class?: string }) {
  return (
    <svg
      class={className}
      xmlns="http://www.w3.org/2000/svg"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.65"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <g transform="rotate(180 12 12)">
        {/* Top-left foot after 180° flip (step 1, softer) */}
        <path
          class="wander-footprint-step wander-footprint-step-1"
          d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"
        />
        <path
          class="wander-footprint-step wander-footprint-step-1"
          d="M16 17h4"
        />
        {/* Bottom-right foot after 180° flip (step 2, slightly clearer) */}
        <path
          class="wander-footprint-step wander-footprint-step-2"
          d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"
        />
        <path
          class="wander-footprint-step wander-footprint-step-2"
          d="M4 13h4"
        />
      </g>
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
                <FootprintsTrailSvg class="wander-connector-footprints" />
                <div class="wander-connector-body">
                  <span class="wander-connector-gap">{stop.gapLabel}</span>
                  {stop.altFork && (
                    <>
                      <span class="wander-connector-sep" aria-hidden="true">
                        ·
                      </span>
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
                    </>
                  )}
                </div>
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
            message: "Pick a path",
            comment:
              "@context: Quiet prompt above the 2 full-card semantic forks on /wander inviting the reader to choose one path",
          }),
        )
      : i18n._(
          msg({
            message: "Continue this path",
            comment:
              "@context: Quiet prompt above a single remaining semantic fork on /wander",
          }),
        );

  const orLabel = i18n._(
    msg({
      message: "or",
      comment:
        "@context: Quiet separator between the two fork cards on /wander showing the reader chooses one path or the other",
    }),
  );

  const refreshForksLabel = i18n._(
    msg({
      message: "refresh",
      comment:
        "@context: Inline link after 'Pick a path, or' above the 2 semantic fork cards on /wander to deal two different next candidates",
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
          <div class="wander-forks-lead">
            <FootprintsTrailSvg class="wander-connector-footprints" />
          </div>
          <div class="wander-forks-header">
            <span class="wander-forks-heading">
              {nextHeading}
              <span class="wander-forks-or-inline">{`, ${orLabel} `}</span>
            </span>
            <button
              type="button"
              class="wander-forks-quiet-btn"
              data-wander-refresh-forks
            >
              {refreshForksLabel}
            </button>
          </div>

          <div
            class={`wander-fork-grid${forks.length === 1 ? " wander-fork-grid-single" : ""}`}
          >
            {forks.map((fork, index) => {
              return (
                <>
                  {index > 0 && (
                    <div class="wander-fork-or" aria-hidden="true">
                      {orLabel}
                    </div>
                  )}
                  <div
                    key={fork.threadId}
                    role="button"
                    tabindex={0}
                    class="wander-fork-card"
                    data-wander-fork-card={fork.threadId}
                    data-wander-fork-index={String(index + 1)}
                    data-wander-fork-title={fork.shortLabel}
                  >
                    <div class="wander-fork-card-head">
                      <span class="wander-fork-gap">{fork.gapLabel}</span>
                      <span class="wander-fork-go" aria-hidden="true">
                        <ArrowRightIcon class="wander-fork-arrow" />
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
                  </div>
                </>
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
  const shareOrLabel = i18n._(
    msg({
      message: "or",
      comment:
        "@context: Quiet separator above the bottom Share as image option on /wander so the reader can wrap up the walk instead of picking another path",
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
          <p
            class="wander-otd"
            data-wander-otd-banner
            hidden={!firstStop.isOnThisDay}
          >
            {firstStop.isOnThisDay && (
              <>
                <span class="wander-otd-dot" aria-hidden="true" />
                <span class="wander-otd-label">
                  {firstStop.openingMetaLabel}
                </span>
              </>
            )}
          </p>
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
            <div class="wander-fork-or" aria-hidden="true">
              {shareOrLabel}
            </div>
            <button
              type="button"
              class="wander-eyebrow-action wander-trail-share-btn"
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
