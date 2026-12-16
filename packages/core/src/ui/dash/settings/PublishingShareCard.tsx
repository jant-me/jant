/**
 * Publishing Stats Share Card
 *
 * One year—or the site's all-time totals—of the publishing stats page as
 * "Share as image" paints it: a tall annual-report sheet on the same warm mat
 * as a post's card, marked `data-share-card-uncut` so the capture never crops
 * it.
 *
 * Single-year card:
 * - centered tinted cover (optional avatar, "My {year} Blog in Review" title,
 *   site address and as-of date, hero word count, and posts/days pill)
 * - rounded calendar card with 5-step green legend + 2×2 highlight tiles
 * - posts and words by format and by month
 * - colophon footer (site name, address, home QR) and quiet Jant mark on the mat
 *
 * All-time card (`year === null`):
 * - centered tinted cover (optional avatar, "My Blog Stats" title, site
 *   address and year span such as `2024–2026`, hero word count, posts/days pill)
 * - 2×2 lifetime highlight tiles (longest streak, busiest year, busiest day
 *   with year, average per post)
 * - posts and words by year and by format
 * - colophon footer and quiet Jant mark on the mat
 *
 * In the author's language, like the page: it lives under `ui/dash/` so its
 * labels come from the translated catalog. 540 px wide, captured at 3x.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../../i18n/context.js";
import {
  JANT_LOGO_PATH_DATA,
  JANT_LOGO_VIEW_BOX,
} from "../../../lib/jant-branding.js";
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
  const fullDayName = new Intl.DateTimeFormat(i18n.locale, {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const isAll = card.year === null;
  const periodLabel = isAll
    ? card.firstYear < card.currentYear
      ? `${card.firstYear}–${card.currentYear}`
      : String(card.currentYear)
    : card.asOfDate
      ? i18n._(
          msg({
            message: "Through {date}",
            comment:
              "@context: Snapshot cutoff date on the publishing stats share card for a year in progress; {date} is a date like Dec 15",
          }),
          { date: dayName.format(utcDate(card.asOfDate)) },
        )
      : null;
  const coverSite = card.siteAddress ?? card.siteName;
  const coverMeta = [coverSite, periodLabel].filter((part): part is string =>
    Boolean(part),
  );
  // Both halves share one column count, so a day is the same size in each.
  const columns =
    card.calendar.length > 0
      ? Math.max(...card.calendar.map((half) => half.columns))
      : 0;
  const { highlights } = card;

  const highlightsBlock = card.posts > 0 && (
    <dl
      class={
        card.calendar.length > 0
          ? "share-publishing-highlights"
          : "share-publishing-highlights share-publishing-highlights-top"
      }
    >
      <div>
        <dt>{labels.longestStreak}</dt>
        <dd>{labels.formatDays(highlights.longestStreakDays)}</dd>
      </div>

      {!isAll && highlights.busiestMonth && (
        <div>
          <dt>{labels.busiestMonth}</dt>
          <dd>
            <span>
              {monthName.format(utcDate(`${highlights.busiestMonth.month}-01`))}
            </span>
            <span class="share-publishing-highlight-sub">
              {" · "}
              {labels.formatPosts(highlights.busiestMonth.posts)}
            </span>
          </dd>
        </div>
      )}

      {isAll && highlights.busiestYear && (
        <div>
          <dt>{labels.busiestYear}</dt>
          <dd>
            <span>{highlights.busiestYear.year}</span>
            <span class="share-publishing-highlight-sub">
              {" · "}
              {labels.formatPosts(highlights.busiestYear.posts)}
            </span>
          </dd>
        </div>
      )}

      {highlights.busiestDay && (
        <div>
          <dt>{labels.busiestDay}</dt>
          <dd>
            <span>
              {(isAll ? fullDayName : dayName).format(
                utcDate(highlights.busiestDay.date),
              )}
            </span>
            <span class="share-publishing-highlight-sub">
              {" · "}
              {labels.formatPosts(highlights.busiestDay.posts)}
            </span>
          </dd>
        </div>
      )}

      <div>
        <dt>{labels.avgPerPost}</dt>
        <dd>{labels.formatWords(highlights.avgWordsPerPost)}</dd>
      </div>
    </dl>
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
        <header class="share-publishing-cover">
          {card.avatarUrl && (
            <img class="share-publishing-avatar" src={card.avatarUrl} alt="" />
          )}
          <h2 class="share-publishing-title">
            {card.year === null
              ? i18n._(
                  msg({
                    message: "My Blog Stats",
                    comment:
                      "@context: Main cover title on the all-time publishing stats share card",
                  }),
                )
              : i18n._(
                  msg({
                    message: "My {year} Blog in Review",
                    comment:
                      "@context: Main cover title on a single-year publishing stats share card; {year} is a four-digit year like 2026",
                  }),
                  { year: String(card.year) },
                )}
          </h2>
          {coverMeta.length > 0 && (
            <p class="share-publishing-meta">{coverMeta.join(" · ")}</p>
          )}

          <div class="share-publishing-totals">
            <dl class="share-publishing-hero">
              <dt>{labels.words}</dt>
              <dd>{number(card.words)}</dd>
            </dl>
            <dl class="share-publishing-subtotals">
              <div>
                <dt>{labels.posts}</dt>
                <dd>{number(card.posts)}</dd>
              </div>
              <span class="share-publishing-subtotals-sep" aria-hidden="true" />
              <div>
                <dt>{labels.activeDays}</dt>
                <dd>{number(card.activeDays)}</dd>
              </div>
            </dl>
          </div>
        </header>

        <div class="share-card-inner">
          {card.calendar.length > 0 && (
            <section class="share-publishing-calendar-card">
              <div class="share-publishing-section-head">
                <span class="share-publishing-section-title">
                  {labels.calendar}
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
            </section>
          )}

          {highlightsBlock}

          {card.posts > 0 &&
            (isAll ? (
              <>
                {card.years.length > 0 && (
                  <CountsTable
                    heading={labels.byYear}
                    postsLabel={labels.posts}
                    wordsLabel={labels.words}
                    formatNumber={number}
                    rows={card.years.map((year) => ({
                      label: String(year.year),
                      posts: year.posts,
                      words: year.words,
                    }))}
                  />
                )}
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
              </>
            ) : (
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
            ))}

          <footer class="share-card-foot">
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

      <div class="share-publishing-brand">
        <svg
          class="share-publishing-brand-mark"
          viewBox={JANT_LOGO_VIEW_BOX}
          aria-hidden="true"
          focusable="false"
        >
          <path fill="currentColor" d={JANT_LOGO_PATH_DATA} />
        </svg>
        <span>Built with Jant</span>
        <span class="share-publishing-brand-dot" aria-hidden="true">
          ·
        </span>
        <span>jant.me</span>
      </div>
    </div>
  );
};
