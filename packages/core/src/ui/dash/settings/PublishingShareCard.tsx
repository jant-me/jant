/**
 * Publishing Stats Share Card
 *
 * One year of the publishing stats page as "Share as image" paints it, on
 * the paper and mat of a post's share card (`ui/share/ShareCard.tsx`): the
 * year set large, its three totals, the year's calendar in two halves, its
 * posts by format, and the post card's footer. Days after today are drawn
 * as empty outlines, so a year in progress reads as one.
 *
 * In the author's language, like the page: it lives under `ui/dash/` so its
 * labels come from the translated catalog. 540 px wide, captured at 3x.
 */

import type { FC } from "hono/jsx";
import { useLingui } from "../../../i18n/context.js";
import type { PublishingShareCardView } from "../../../lib/publishing-share-card.js";
import { PUBLISHING_FORMATS } from "../../../services/publishing.js";
import { getPublishingLabels } from "./publishing-labels.js";

const Avatar: FC<{ card: PublishingShareCardView }> = ({ card }) => {
  if (card.avatarUrl) {
    return <img class="share-card-avatar" src={card.avatarUrl} alt="" />;
  }
  const initial = Array.from(card.siteName.trim())[0];
  return initial ? (
    <span class="share-card-avatar" aria-hidden="true">
      {initial}
    </span>
  ) : null;
};

export const PublishingShareCard: FC<{ card: PublishingShareCardView }> = ({
  card,
}) => {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const number = new Intl.NumberFormat(i18n.locale).format;
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  // Both halves share one column count, so a day is the same size in each.
  const columns = Math.max(...card.calendar.map((half) => half.columns));
  return (
    <div
      class="share-card share-card-publishing"
      data-share-card
      data-file-name={card.fileName}
      lang={i18n.locale}
    >
      <div class="share-card-paper">
        <div class="share-card-inner">
          <div class="share-publishing-label">{labels.title}</div>
          <h2 class="share-publishing-year">{card.year}</h2>

          <dl class="share-publishing-totals">
            {[
              [labels.posts, card.posts] as const,
              [labels.words, card.words] as const,
              [labels.activeDays, card.activeDays] as const,
            ].map(([name, value]) => (
              <div>
                <dt>{name}</dt>
                <dd>{number(value)}</dd>
              </div>
            ))}
          </dl>

          <div class="share-publishing-calendar" style={`--columns:${columns}`}>
            {card.calendar.map((half) => (
              <div class="share-publishing-half">
                <div class="share-publishing-months">
                  {half.months.map((month) => (
                    <span
                      style={`grid-column:${month.columnStart} / ${month.columnEnd}`}
                    >
                      {monthName.format(month.date)}
                    </span>
                  ))}
                </div>
                <div class="share-publishing-grid">
                  {half.cells.map((cell) => (
                    <span
                      data-future={cell.counted ? undefined : ""}
                      style={`grid-row:${cell.row};grid-column:${cell.column};--intensity:${cell.intensity}%`}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>

          <ul class="share-publishing-formats">
            {PUBLISHING_FORMATS.map((format) => (
              <li>
                <span>{labels.formats[format]}</span>
                <span class="share-publishing-count">
                  {number(card.formats[format].posts)}
                </span>
              </li>
            ))}
          </ul>

          <footer class="share-card-foot">
            <Avatar card={card} />
            <div class="share-card-source">
              <span class="share-card-site">{card.siteName}</span>
              {card.siteAddress && (
                <span class="share-card-address">{card.siteAddress}</span>
              )}
            </div>
            <span
              class="share-card-qr"
              dangerouslySetInnerHTML={{ __html: card.qrSvg }}
            />
          </footer>
        </div>
      </div>
    </div>
  );
};
