/**
 * Publishing Stats Share Card
 *
 * One year of the publishing stats page as "Share as image" paints it: a tall
 * annual-report sheet on the same warm mat as a post's card, marked
 * `data-share-card-uncut` so the capture never crops it.
 *
 * Top to bottom:
 * - cover masthead (eyebrow, as-of date for a year in progress, large year)
 *   and the three headline totals
 * - the year's calendar in two halves with a quiet 4-step legend, followed by
 *   four rhythm highlights (longest streak, busiest month, busiest day,
 *   average words per post)
 * - posts and words by format, with accent-tinted proportional bars
 * - posts and words by month
 * - the post card's colophon footer (avatar, site name, address, home QR)
 *
 * In the author's language, like the page: it lives under `ui/dash/` so its
 * labels come from the translated catalog. 540 px wide, captured at 3x.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../../i18n/context.js";
import type { PublishingShareCardView } from "../../../lib/publishing-share-card.js";
import {
  PUBLISHING_FORMATS,
  type PublishingCounts,
} from "../../../services/publishing.js";
import { getPublishingLabels } from "./publishing-labels.js";

const LEGEND_LEVELS = [0, 1, 2, 3, 4] as const;

interface TableRow extends PublishingCounts {
  label: string;
}

function utcDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
}

function shareOf(value: number, peak: number): string {
  if (peak <= 0 || value <= 0) return "0%";
  return `${Math.round((value / peak) * 1000) / 10}%`;
}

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

const CountsTable: FC<{
  heading: string;
  postsLabel: string;
  wordsLabel: string;
  rows: TableRow[];
  formatNumber: (value: number) => string;
}> = ({ heading, postsLabel, wordsLabel, rows, formatNumber }) => {
  const peakPosts = Math.max(0, ...rows.map((row) => row.posts));
  const peakWords = Math.max(0, ...rows.map((row) => row.words));
  return (
    <section class="share-publishing-section">
      <table class="share-publishing-table">
        <colgroup>
          <col class="share-publishing-col-label" />
          <col class="share-publishing-col-posts" />
          <col class="share-publishing-col-words" />
        </colgroup>
        <thead>
          <tr>
            <th scope="col">{heading}</th>
            <th scope="col">{postsLabel}</th>
            <th scope="col">{wordsLabel}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr data-zero={row.posts === 0 ? "" : undefined}>
              <th scope="row">{row.label}</th>
              <td
                data-peak={
                  peakPosts > 0 && row.posts === peakPosts ? "" : undefined
                }
                data-zero={row.posts === 0 ? "" : undefined}
                style={`--share:${shareOf(row.posts, peakPosts)}`}
              >
                {formatNumber(row.posts)}
              </td>
              <td
                data-peak={
                  peakWords > 0 && row.words === peakWords ? "" : undefined
                }
                data-zero={row.words === 0 ? "" : undefined}
                style={`--share:${shareOf(row.words, peakWords)}`}
              >
                {formatNumber(row.words)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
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
  const dayName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  // Both halves share one column count, so a day is the same size in each.
  const columns = Math.max(...card.calendar.map((half) => half.columns));
  const { highlights } = card;
  const postCountLabel = (count: number) =>
    i18n._(
      msg({
        message: "{count, plural, one {# post} other {# posts}}",
        comment:
          "@context: Short post count paired with a peak month or day on the publishing stats share card",
      }),
      { count },
    );

  return (
    <div
      class="share-card share-card-publishing"
      data-share-card
      data-share-card-uncut
      data-file-name={card.fileName}
      lang={i18n.locale}
    >
      <div class="share-card-paper">
        <div class="share-card-inner">
          <header class="share-publishing-head">
            <div class="share-publishing-eyebrow">
              <span>{labels.title}</span>
              {card.asOfDate && (
                <span class="share-publishing-as-of">
                  {i18n._(
                    msg({
                      message: "Through {date}",
                      comment:
                        "@context: Snapshot cutoff date on the publishing stats share card for a year in progress; {date} is a date like Dec 15",
                    }),
                    { date: dayName.format(utcDate(card.asOfDate)) },
                  )}
                </span>
              )}
            </div>
            <h2 class="share-publishing-year">{card.year}</h2>
          </header>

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

          <section class="share-publishing-section">
            <div class="share-publishing-section-head">
              <span class="share-publishing-section-title">
                {i18n._(
                  msg({
                    message: "Calendar",
                    comment:
                      "@context: Section heading above the year activity calendar on the publishing stats share card",
                  }),
                )}
              </span>
              <span class="share-publishing-legend" aria-hidden="true">
                {LEGEND_LEVELS.map((level) => (
                  <span data-level={String(level)} />
                ))}
              </span>
            </div>

            <div
              class="share-publishing-calendar"
              style={`--columns:${columns}`}
            >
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
                        data-level={
                          cell.counted ? String(cell.level) : undefined
                        }
                        data-future={cell.counted ? undefined : ""}
                        style={`grid-row:${cell.row};grid-column:${cell.column}`}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {card.posts > 0 && (
              <dl class="share-publishing-highlights">
                <div>
                  <dt>
                    {i18n._(
                      msg({
                        message: "Longest streak",
                        comment:
                          "@context: Highlight label on the publishing stats share card for the longest run of consecutive publishing days",
                      }),
                    )}
                  </dt>
                  <dd>
                    {i18n._(
                      msg({
                        message: "{count, plural, one {# day} other {# days}}",
                        comment:
                          "@context: Length of the longest publishing streak on the publishing stats share card",
                      }),
                      { count: highlights.longestStreakDays },
                    )}
                  </dd>
                </div>

                {highlights.busiestMonth && (
                  <div>
                    <dt>
                      {i18n._(
                        msg({
                          message: "Busiest month",
                          comment:
                            "@context: Highlight label on the publishing stats share card for the month with the most posts",
                        }),
                      )}
                    </dt>
                    <dd>
                      <span>
                        {monthName.format(
                          utcDate(`${highlights.busiestMonth.month}-01`),
                        )}
                      </span>
                      <span class="share-publishing-highlight-sub">
                        {" · "}
                        {postCountLabel(highlights.busiestMonth.posts)}
                      </span>
                    </dd>
                  </div>
                )}

                {highlights.busiestDay && (
                  <div>
                    <dt>
                      {i18n._(
                        msg({
                          message: "Busiest day",
                          comment:
                            "@context: Highlight label on the publishing stats share card for the day with the most posts",
                        }),
                      )}
                    </dt>
                    <dd>
                      <span>
                        {dayName.format(utcDate(highlights.busiestDay.date))}
                      </span>
                      <span class="share-publishing-highlight-sub">
                        {" · "}
                        {postCountLabel(highlights.busiestDay.posts)}
                      </span>
                    </dd>
                  </div>
                )}

                <div>
                  <dt>
                    {i18n._(
                      msg({
                        message: "Average per post",
                        comment:
                          "@context: Highlight label on the publishing stats share card for mean words per post",
                      }),
                    )}
                  </dt>
                  <dd>
                    {i18n._(
                      msg({
                        message:
                          "{count, plural, one {# word} other {# words}}",
                        comment:
                          "@context: Mean word count per post on the publishing stats share card",
                      }),
                      { count: highlights.avgWordsPerPost },
                    )}
                  </dd>
                </div>
              </dl>
            )}
          </section>

          {card.posts > 0 && (
            <>
              <CountsTable
                heading={labels.byFormat}
                postsLabel={labels.posts}
                wordsLabel={labels.words}
                formatNumber={number}
                rows={PUBLISHING_FORMATS.map((format) => ({
                  label: labels.formats[format],
                  ...card.formats[format],
                }))}
              />

              {card.months.length > 0 && (
                <CountsTable
                  heading={labels.byMonth}
                  postsLabel={labels.posts}
                  wordsLabel={labels.words}
                  formatNumber={number}
                  rows={card.months.map((month) => ({
                    label: monthName.format(utcDate(`${month.month}-01`)),
                    posts: month.posts,
                    words: month.words,
                  }))}
                />
              )}
            </>
          )}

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
