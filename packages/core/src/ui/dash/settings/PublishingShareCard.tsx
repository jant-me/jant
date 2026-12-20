/**
 * Publishing Stats Share Card
 *
 * One year—or the site's all-time totals—of the publishing stats page as
 * "Share as image" paints it: a tall annual-report sheet on the same warm mat
 * as a post's card, marked `data-share-card-uncut` so the capture never crops
 * it.
 *
 * Narrative flow:
 * - centered tinted cover (optional avatar, "My {year} Blog in Review" or
 *   "My Blog Stats" title, site address and period, hero word count, pill)
 * - rounded heatmap card (the year's days; for all time, every day since the
 *   first post when that is within a year, else years × months) + 2×2
 *   highlight tiles + 24h rhythm
 * - segmented format proportion bar + 2×2 legend
 * - curated top lists (collections, shared sites, most quoted)
 * - archival timeline: 12-month mirror dual-bar chart (single year) or
 *   direct-labeled paired yearly bars (all time)
 * - colophon footer (avatar, site name, address, home QR)
 *
 * In the author's language, like the page: it lives under `ui/dash/` so its
 * labels come from the translated catalog. 540 px wide, captured at 3x.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../../i18n/context.js";
import {
  formatCompactCount,
  formatSharePercent,
  type PublishingShareCardView,
} from "../../../lib/publishing-share-card.js";
import {
  PUBLISHING_FORMATS,
  type PublishingCounts,
  type PublishingFormat,
  type PublishingMonth,
  type PublishingYear,
} from "../../../services/publishing.js";
import type {
  CalendarSegment,
  CalendarYearRow,
} from "../../../lib/publishing-calendar.js";
import { getPublishingLabels } from "./publishing-labels.js";

const LEGEND_LEVELS = [0, 1, 2, 3, 4] as const;
const RHYTHM_TICKS = ["00", "06", "12", "18", "24"] as const;
const MONTH_NUMBERS = [
  "01",
  "02",
  "03",
  "04",
  "05",
  "06",
  "07",
  "08",
  "09",
  "10",
  "11",
  "12",
] as const;

function utcDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
}

function shareOf(value: number, peak: number): string {
  if (peak <= 0 || value <= 0) return "0%";
  return `${Math.round((value / peak) * 1000) / 10}%`;
}

function ratioOf(value: number, peak: number): string {
  if (peak <= 0 || value <= 0) return "0";
  return String(Math.round((value / peak) * 1000) / 1000);
}

/**
 * Days in segments, one column per week, Monday on top. Every segment takes
 * the widest one's columns, so a day is the same size in each.
 */
const DaySegments: FC<{
  segments: CalendarSegment[];
  monthName: Intl.DateTimeFormat;
}> = ({ segments, monthName }) => {
  const columns = Math.max(0, ...segments.map((segment) => segment.columns));
  return (
    <div class="share-publishing-calendar" style={`--columns:${columns}`}>
      {segments.map((segment) => (
        <div class="share-publishing-half">
          <div class="share-publishing-months">
            {segment.months.map((month) => (
              <span
                style={`grid-column:${month.columnStart} / ${month.columnEnd}`}
              >
                {monthName.format(month.date)}
              </span>
            ))}
          </div>
          <div class="share-publishing-grid">
            {segment.cells.map((cell) => (
              <span
                data-level={cell.counted ? String(cell.level) : undefined}
                data-future={cell.counted ? undefined : ""}
                style={`grid-row:${cell.row};grid-column:${cell.column}`}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
};

/**
 * All time as years × months, a row per year in small tiles, with the
 * year's post count at the end of the row. Months before the first post's
 * and after this one are left blank: not counted, never a month without
 * posts.
 */
const MonthMatrix: FC<{
  rows: CalendarYearRow[];
  monthName: Intl.DateTimeFormat;
  formatPosts: (count: number) => string;
}> = ({ rows, monthName, formatPosts }) => (
  <div class="share-publishing-matrix" aria-hidden="true">
    <span />
    {(rows[0]?.months ?? []).map((month) => (
      <span class="share-publishing-matrix-month">
        {monthName.format(month.date)}
      </span>
    ))}
    <span />
    {rows.map((row) => (
      <>
        <span class="share-publishing-matrix-year">{row.year}</span>
        {row.months.map((month) => (
          <span
            class="share-publishing-matrix-cell"
            data-level={month.counted ? String(month.level) : undefined}
            data-future={month.counted ? undefined : ""}
          />
        ))}
        <span class="share-publishing-matrix-total">
          {formatPosts(row.posts)}
        </span>
      </>
    ))}
  </div>
);

const FooterAvatar: FC<{ card: PublishingShareCardView }> = ({ card }) => {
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

interface FormatItem extends PublishingCounts {
  key: PublishingFormat;
  label: string;
}

const FormatBreakdown: FC<{
  heading: string;
  totalPosts: number;
  items: FormatItem[];
  formatPosts: (count: number) => string;
  formatWords: (count: number) => string;
}> = ({ heading, totalPosts, items, formatPosts, formatWords }) => (
  <section class="share-publishing-section">
    <div class="share-publishing-section-head">
      <span class="share-publishing-section-title">{heading}</span>
    </div>
    <div class="share-publishing-format-strip" aria-hidden="true">
      {items
        .filter((item) => item.posts > 0)
        .map((item) => (
          <span
            class="share-publishing-format-seg"
            data-format={item.key}
            style={`flex-grow:${item.posts}`}
          />
        ))}
    </div>
    <div class="share-publishing-format-legend">
      {items.map((item) => (
        <div
          class="share-publishing-format-item"
          data-zero={item.posts === 0 ? "" : undefined}
        >
          <span class="share-publishing-format-row">
            <span
              class="share-publishing-format-dot"
              data-format={item.key}
              aria-hidden="true"
            />
            <span class="share-publishing-format-name">{item.label}</span>
            <span class="share-publishing-format-pct">
              {formatSharePercent(item.posts, totalPosts)}
            </span>
          </span>
          <span class="share-publishing-format-detail">
            {formatPosts(item.posts)}
            {" · "}
            {formatWords(item.words)}
          </span>
        </div>
      ))}
    </div>
  </section>
);

type RankedTone = "collections" | "domains" | "quotes";

interface RankedRow {
  label: string;
  posts: number;
}

const RankedSection: FC<{
  heading: string;
  tone: RankedTone;
  postsLabel: string;
  rows: RankedRow[];
  formatNumber: (value: number) => string;
}> = ({ heading, tone, postsLabel, rows, formatNumber }) => {
  const peak = Math.max(0, ...rows.map((row) => row.posts));
  const hasDistinctPeak =
    peak > 0 && rows.length > 1 && rows.some((row) => row.posts < peak);
  return (
    <section class="share-publishing-section">
      <div class="share-publishing-section-head">
        <span class="share-publishing-section-title">{heading}</span>
        <span class="share-publishing-section-unit">{postsLabel}</span>
      </div>
      <ol class="share-publishing-ranked-list" data-tone={tone}>
        {rows.map((row, index) => {
          const isPeak = hasDistinctPeak && row.posts === peak;
          return (
            <li
              class="share-publishing-ranked-item"
              data-peak={isPeak ? "" : undefined}
            >
              <span class="share-publishing-ranked-index" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div class="share-publishing-ranked-body">
                <div class="share-publishing-ranked-meta">
                  <span class="share-publishing-ranked-label">{row.label}</span>
                  <span class="share-publishing-ranked-count">
                    {formatNumber(row.posts)}
                  </span>
                </div>
                <div class="share-publishing-ranked-track" aria-hidden="true">
                  <span
                    class="share-publishing-ranked-fill"
                    style={`width:${shareOf(row.posts, peak)}`}
                  />
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
};

const MonthlyMirrorCard: FC<{
  year: number;
  heading: string;
  postsLabel: string;
  wordsLabel: string;
  months: PublishingMonth[];
  monthName: Intl.DateTimeFormat;
}> = ({ year, heading, postsLabel, wordsLabel, months, monthName }) => {
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const peakPosts = Math.max(0, ...months.map((m) => m.posts));
  const peakWords = Math.max(0, ...months.map((m) => m.words));
  const hasDistinctPostPeak =
    peakPosts > 0 && months.some((m) => m.posts > 0 && m.posts < peakPosts);
  const hasDistinctWordPeak =
    peakWords > 0 && months.some((m) => m.words > 0 && m.words < peakWords);

  return (
    <section class="share-publishing-monthly-card">
      <div class="share-publishing-section-head share-publishing-monthly-head">
        <span class="share-publishing-section-title">{heading}</span>
        <div class="share-publishing-metric-legend" aria-hidden="true">
          <span>
            <i class="share-publishing-key-swatch" data-metric="posts" />
            {postsLabel}
          </span>
          <span>
            <i class="share-publishing-key-swatch" data-metric="words" />
            {wordsLabel}
          </span>
        </div>
      </div>
      <div class="share-publishing-monthly-grid">
        {MONTH_NUMBERS.map((mm) => {
          const key = `${year}-${mm}`;
          const entry = byMonth.get(key);
          const monthLabel = monthName.format(utcDate(`${key}-01`));
          const future = !entry;
          const posts = entry?.posts ?? 0;
          const words = entry?.words ?? 0;
          const postPeak =
            !future &&
            peakPosts > 0 &&
            posts === peakPosts &&
            (hasDistinctPostPeak || posts > 0);
          const wordPeak =
            !future &&
            peakWords > 0 &&
            words === peakWords &&
            (hasDistinctWordPeak || words > 0);

          return (
            <div
              class="share-publishing-monthly-col"
              data-future={future ? "" : undefined}
              data-zero={!future && posts === 0 ? "" : undefined}
            >
              <div class="share-publishing-monthly-upper" aria-hidden="true">
                {!future && posts > 0 && (
                  <span
                    class="share-publishing-monthly-val"
                    data-peak={postPeak ? "" : undefined}
                  >
                    {formatCompactCount(posts)}
                  </span>
                )}
                <span
                  class="share-publishing-monthly-bar"
                  data-metric="posts"
                  data-peak={postPeak ? "" : undefined}
                  data-zero={posts === 0 ? "" : undefined}
                  style={`--bar:${shareOf(posts, peakPosts)}`}
                />
              </div>
              <span class="share-publishing-monthly-label">{monthLabel}</span>
              <div class="share-publishing-monthly-lower" aria-hidden="true">
                <span
                  class="share-publishing-monthly-bar"
                  data-metric="words"
                  data-peak={wordPeak ? "" : undefined}
                  data-zero={words === 0 ? "" : undefined}
                  style={`--bar:${shareOf(words, peakWords)}`}
                />
                {!future && words > 0 && (
                  <span
                    class="share-publishing-monthly-val"
                    data-peak={wordPeak ? "" : undefined}
                  >
                    {formatCompactCount(words)}
                  </span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
};

const YearlyBreakdown: FC<{
  heading: string;
  postsLabel: string;
  wordsLabel: string;
  years: PublishingYear[];
  formatPosts: (count: number) => string;
  formatWords: (count: number) => string;
}> = ({ heading, postsLabel, wordsLabel, years, formatPosts, formatWords }) => {
  const peakPosts = Math.max(0, ...years.map((row) => row.posts));
  const peakWords = Math.max(0, ...years.map((row) => row.words));
  const hasDistinctPostPeak =
    peakPosts > 0 &&
    years.length > 1 &&
    years.some((row) => row.posts < peakPosts);
  const hasDistinctWordPeak =
    peakWords > 0 &&
    years.length > 1 &&
    years.some((row) => row.words < peakWords);

  return (
    <section class="share-publishing-section">
      <div class="share-publishing-section-head">
        <span class="share-publishing-section-title">{heading}</span>
        <div class="share-publishing-metric-legend" aria-hidden="true">
          <span>
            <i class="share-publishing-key-swatch" data-metric="posts" />
            {postsLabel}
          </span>
          <span>
            <i class="share-publishing-key-swatch" data-metric="words" />
            {wordsLabel}
          </span>
        </div>
      </div>
      <ol class="share-publishing-yearly-list">
        {years.map((row) => {
          const postPeak = hasDistinctPostPeak && row.posts === peakPosts;
          const wordPeak = hasDistinctWordPeak && row.words === peakWords;
          return (
            <li
              class="share-publishing-yearly-item"
              data-zero={row.posts === 0 ? "" : undefined}
            >
              <span class="share-publishing-yearly-year">{row.year}</span>
              <div class="share-publishing-yearly-bars">
                <div class="share-publishing-yearly-track">
                  <span
                    class="share-publishing-yearly-bar"
                    data-metric="posts"
                    data-peak={postPeak ? "" : undefined}
                    data-zero={row.posts === 0 ? "" : undefined}
                    style={`--ratio:${ratioOf(row.posts, peakPosts)}`}
                    aria-hidden="true"
                  />
                  <span
                    class="share-publishing-yearly-val"
                    data-peak={postPeak ? "" : undefined}
                    data-zero={row.posts === 0 ? "" : undefined}
                  >
                    {formatPosts(row.posts)}
                  </span>
                </div>
                <div class="share-publishing-yearly-track">
                  <span
                    class="share-publishing-yearly-bar"
                    data-metric="words"
                    data-peak={wordPeak ? "" : undefined}
                    data-zero={row.words === 0 ? "" : undefined}
                    style={`--ratio:${ratioOf(row.words, peakWords)}`}
                    aria-hidden="true"
                  />
                  <span
                    class="share-publishing-yearly-val"
                    data-peak={wordPeak ? "" : undefined}
                    data-zero={row.words === 0 ? "" : undefined}
                  >
                    {formatWords(row.words)}
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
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
  const narrowMonthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "narrow",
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
  const { highlights } = card;
  const formatItems: FormatItem[] = PUBLISHING_FORMATS.map((key) => ({
    key,
    label: labels.formats[key],
    ...card.formats[key],
  }));

  const highlightsBlock = card.posts > 0 && (
    <dl
      class={
        card.heatmap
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
          {card.heatmap && (
            <section
              class="share-publishing-calendar-card"
              data-heatmap={card.heatmap.kind}
            >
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

              {card.heatmap.kind === "months" ? (
                <MonthMatrix
                  rows={card.heatmap.rows}
                  monthName={narrowMonthName}
                  formatPosts={labels.formatPosts}
                />
              ) : (
                <DaySegments
                  segments={card.heatmap.segments}
                  monthName={monthName}
                />
              )}
            </section>
          )}

          {highlightsBlock}

          {card.rhythm && (
            <section class="share-publishing-rhythm">
              <div class="share-publishing-rhythm-head">
                <span class="share-publishing-section-title">
                  {labels.writingRhythm}
                </span>
                <span class="share-publishing-rhythm-summary">
                  {labels.formatRhythmSummary(card.rhythm)}
                </span>
              </div>
              <div class="share-publishing-rhythm-bars" aria-hidden="true">
                {card.hours.map((count) => (
                  <span
                    class="share-publishing-rhythm-bar"
                    data-peak={
                      card.rhythm && count === card.rhythm.peakCount
                        ? ""
                        : undefined
                    }
                    data-zero={count === 0 ? "" : undefined}
                    style={`--bar:${shareOf(count, card.rhythm?.peakCount ?? 0)}`}
                  />
                ))}
              </div>
              <div class="share-publishing-rhythm-axis" aria-hidden="true">
                {RHYTHM_TICKS.map((tick) => (
                  <span>{tick}</span>
                ))}
              </div>
            </section>
          )}

          {card.posts > 0 && (
            <FormatBreakdown
              heading={labels.byFormat}
              totalPosts={card.posts}
              items={formatItems}
              formatPosts={labels.formatPosts}
              formatWords={labels.formatWords}
            />
          )}

          {card.topCollections.length > 0 && (
            <RankedSection
              heading={labels.topCollections}
              tone="collections"
              postsLabel={labels.posts}
              formatNumber={number}
              rows={card.topCollections.map((col) => ({
                label: col.title,
                posts: col.posts,
              }))}
            />
          )}
          {card.topDomains.length > 0 && (
            <RankedSection
              heading={labels.topDomains}
              tone="domains"
              postsLabel={labels.posts}
              formatNumber={number}
              rows={card.topDomains.map((domain) => ({
                label: domain.label,
                posts: domain.posts,
              }))}
            />
          )}
          {card.topQuoteAuthors.length > 0 && (
            <RankedSection
              heading={labels.topQuoteAuthors}
              tone="quotes"
              postsLabel={labels.posts}
              formatNumber={number}
              rows={card.topQuoteAuthors.map((author) => ({
                label: author.label,
                posts: author.posts,
              }))}
            />
          )}

          {card.posts > 0 &&
            (isAll
              ? card.years.length > 0 && (
                  <YearlyBreakdown
                    heading={labels.byYear}
                    postsLabel={labels.posts}
                    wordsLabel={labels.words}
                    years={card.years}
                    formatPosts={labels.formatPosts}
                    formatWords={labels.formatWords}
                  />
                )
              : card.year !== null &&
                card.months.length > 0 && (
                  <MonthlyMirrorCard
                    year={card.year}
                    heading={labels.byMonth}
                    postsLabel={labels.posts}
                    wordsLabel={labels.words}
                    months={card.months}
                    monthName={monthName}
                  />
                ))}

          <footer class="share-card-foot">
            <FooterAvatar card={card} />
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
