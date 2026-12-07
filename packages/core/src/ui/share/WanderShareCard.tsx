/**
 * Wander Trail Share Card
 *
 * Renders the walked `/wander` trail as a vertical constellation of crisp,
 * full-width stationery paper cards resting on one warm theme-tinted mat
 * (540 px wide), joined down the center by the same downward Lucide footprints,
 * quiet time leap, and 2 fading micro-dots used on the live `/wander` page.
 *
 * Marked with `data-share-card-uncut` so `share-capture.ts` never crops the
 * trail to one phone screen, adapts capture scale to total height, and paints
 * a crisp shadow beneath every `.share-card-paper` card on the mat.
 * Render inside `renderIconsInline()`.
 */

import type { FC } from "hono/jsx";
import type {
  ShareCardFile,
  ShareCardThreadPost,
} from "../../lib/share-card.js";
import type {
  WanderShareCardView,
  WanderShareStopView,
} from "../../lib/wander-share-card.js";
import { DecorativeQuoteMark } from "../shared/DecorativeQuoteMark.js";
import { Icon } from "../shared/Icon.js";
import { formatChars, formatSize } from "../shared/MediaGallery.js";

function formatDuration(totalSeconds: number): string {
  const seconds = Math.round(totalSeconds);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}`
    : `${minutes}:${rest}`;
}

function fileMeta(file: ShareCardFile): string | null {
  if (file.size !== undefined) return formatSize(file.size);
  if (file.durationSeconds !== undefined) {
    return formatDuration(file.durationSeconds);
  }
  if (file.chars !== undefined && file.chars > 0) {
    return formatChars(file.chars);
  }
  return null;
}

const StopFiles: FC<{ stop: WanderShareStopView }> = ({ stop }) => {
  if (stop.files.length === 0) return null;
  return (
    <ul class="share-card-files share-wander-files">
      {stop.files.map((file) => {
        const meta = fileMeta(file);
        return (
          <li class="share-card-file" data-kind={file.kind}>
            <span class="share-card-file-format">{file.format}</span>
            <span class="share-card-file-text">
              <span class="share-card-file-title">{file.title}</span>
              {meta && <span class="share-card-file-meta">{meta}</span>}
            </span>
          </li>
        );
      })}
      {stop.moreFiles > 0 && (
        <li class="share-card-file-more">+{stop.moreFiles}</li>
      )}
    </ul>
  );
};

const StopImages: FC<{ stop: WanderShareStopView }> = ({ stop }) => {
  if (stop.images.length === 0) return null;
  const last = stop.images.length - 1;
  return (
    <div
      class="share-card-images share-wander-images"
      data-count={String(stop.images.length)}
    >
      {stop.images.map((image, index) => (
        <div class="share-card-image">
          <img
            src={image.url}
            alt=""
            width={image.width}
            height={image.height}
          />
          {image.video && (
            <span class="share-card-play" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          )}
          {index === last && stop.moreImages > 0 && (
            <span class="share-card-more-images">+{stop.moreImages}</span>
          )}
        </div>
      ))}
    </div>
  );
};

const Avatar: FC<{ card: WanderShareCardView }> = ({ card }) => {
  if (card.avatarUrl) {
    return <img class="share-card-avatar" src={card.avatarUrl} alt="" />;
  }
  const initial = Array.from(card.siteName.trim())[0];
  return initial ? (
    <span class="share-card-avatar share-wander-avatar" aria-hidden="true">
      {initial}
    </span>
  ) : null;
};

const ContextImages: FC<{ post: ShareCardThreadPost }> = ({ post }) => {
  const images = post.images ?? [];
  if (images.length === 0) return null;
  const last = images.length - 1;
  const more = post.moreImages ?? 0;
  return (
    <div class="share-card-context-images" data-count={String(images.length)}>
      {images.map((image, index) => (
        <span class="share-card-context-image">
          <img src={image.url} alt="" />
          {image.video && (
            <span class="share-card-play" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="currentColor">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
          )}
          {index === last && more > 0 && (
            <span class="share-card-more-images">+{more}</span>
          )}
        </span>
      ))}
    </div>
  );
};

const StopPostBody: FC<{
  stop: WanderShareStopView;
  imagesInside?: boolean;
}> = ({ stop, imagesInside }) => {
  const quoteSource = [stop.quote?.attribution, stop.quote?.source]
    .filter(Boolean)
    .join(" · ");
  const thread = stop.thread;

  return (
    <>
      <div class="share-wander-stop-date">
        {stop.date}
        {thread && (
          <span class="share-card-thread-position">
            {thread.total} / {thread.total}
          </span>
        )}
      </div>

      {stop.link && (stop.link.domain || stop.link.title) && (
        <div class="share-wander-link">
          {stop.link.domain && (
            <div class="share-card-link-domain share-wander-link-domain">
              <Icon name="link-domain" />
              <span>{stop.link.domain}</span>
            </div>
          )}
          {stop.link.title && (
            <h3 class="share-wander-link-title">{stop.link.title}</h3>
          )}
        </div>
      )}

      {stop.quote && (
        <figure class="share-wander-quote">
          <DecorativeQuoteMark class="share-wander-quote-mark" />
          <blockquote
            class="share-wander-quote-text"
            data-size={stop.quote.size}
          >
            {stop.quote.text}
          </blockquote>
          {quoteSource && (
            <figcaption class="share-card-quote-source share-wander-quote-source">
              {quoteSource}
            </figcaption>
          )}
        </figure>
      )}

      {stop.title && <h3 class="share-wander-stop-title">{stop.title}</h3>}

      {stop.bodyHtml && (
        <div
          class={
            stop.hasMore
              ? "share-card-body share-wander-stop-body has-more"
              : "share-card-body share-wander-stop-body"
          }
          dangerouslySetInnerHTML={{ __html: stop.bodyHtml }}
        />
      )}

      {stop.hasMore && !stop.bodyHtml && (
        <div class="share-card-more" aria-hidden="true">
          …
        </div>
      )}

      {imagesInside && <StopImages stop={stop} />}

      <StopFiles stop={stop} />
    </>
  );
};

const StopCard: FC<{ stop: WanderShareStopView }> = ({ stop }) => {
  const thread = stop.thread;

  return (
    <article
      class="share-card-paper share-wander-card"
      data-layout={stop.layout}
      data-thread={thread ? "" : undefined}
      lang={stop.language}
    >
      {!thread && <StopImages stop={stop} />}
      <div class="share-wander-card-inner">
        {thread ? (
          <div class="share-card-thread share-wander-thread">
            <div
              class={`share-card-thread-item share-card-context is-root${thread.root.source ? " has-source" : ""}`}
              data-format={thread.root.format}
            >
              <div class="share-wander-context-date">{thread.root.date}</div>
              {thread.root.title || thread.root.text ? (
                <div class="share-card-context-text">
                  {thread.root.title && (
                    <span class="share-card-context-title">
                      {thread.root.title}
                    </span>
                  )}
                  {thread.root.text && (
                    <span class="share-card-context-body">
                      {thread.root.text}
                    </span>
                  )}
                  {thread.root.source && (
                    <span class="share-card-context-source">
                      {thread.root.source}
                    </span>
                  )}
                </div>
              ) : (
                <ContextImages post={thread.root} />
              )}
            </div>
            {thread.hidden > 0 && (
              <div
                class="share-card-thread-item share-card-thread-gap"
                data-hidden={String(thread.hidden)}
                aria-hidden="true"
              />
            )}
            <div class="share-card-thread-item share-card-thread-current">
              <StopPostBody stop={stop} imagesInside />
            </div>
          </div>
        ) : (
          <StopPostBody stop={stop} />
        )}
      </div>
    </article>
  );
};

const WanderFootprintsIcon: FC<{ class: string }> = ({ class: className }) => (
  <svg
    class={className}
    xmlns="http://www.w3.org/2000/svg"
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
        class="share-wander-footprint-1"
        d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"
      />
      <path class="share-wander-footprint-1" d="M16 17h4" />
      {/* Bottom-right foot after 180° flip (step 2, slightly clearer) */}
      <path
        class="share-wander-footprint-2"
        d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"
      />
      <path class="share-wander-footprint-2" d="M4 13h4" />
    </g>
  </svg>
);

const TrailDots: FC<{ class?: string }> = ({ class: className = "" }) => (
  <span
    class={className ? `share-wander-dots ${className}` : "share-wander-dots"}
    aria-hidden="true"
  >
    <span class="share-wander-dot share-wander-dot-1" />
    <span class="share-wander-dot share-wander-dot-2" />
  </span>
);

export const WanderShareCard: FC<{ card: WanderShareCardView }> = ({
  card,
}) => (
  <div
    class="share-card share-card-wander"
    data-share-card
    data-share-card-uncut
    data-file-name={card.fileName}
    lang={card.language}
  >
    <header class="share-wander-head">
      <WanderFootprintsIcon class="share-wander-mark" />
      <h2 class="share-wander-title">{card.title}</h2>
      <span class="share-wander-meta">{card.metaLabel}</span>
      <TrailDots class="share-wander-head-dots" />
    </header>

    <ol class="share-wander-trail">
      {card.stops.map((stop, index) => (
        <li class="share-wander-entry">
          {index > 0 && (
            <div class="share-wander-connector" aria-hidden="true">
              <WanderFootprintsIcon class="share-wander-connector-footprints" />
              {stop.gapLabel && (
                <span class="share-wander-gap">{stop.gapLabel}</span>
              )}
              <TrailDots />
            </div>
          )}
          <StopCard stop={stop} />
        </li>
      ))}
    </ol>

    <footer class="share-card-foot share-wander-foot">
      <Avatar card={card} />
      <div class="share-card-source">
        <span class="share-card-site">{card.siteName}</span>
        {card.siteAddress && (
          <span class="share-card-address share-wander-address">
            {card.siteAddress}
          </span>
        )}
      </div>
      <span
        class="share-card-qr share-wander-qr"
        dangerouslySetInnerHTML={{ __html: card.qrSvg }}
      />
    </footer>
  </div>
);
