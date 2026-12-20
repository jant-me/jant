import { msg } from "@lingui/core/macro";
import { useLingui } from "../../../i18n/context.js";
import {
  layoutPublishingHeatmap,
  type CalendarSegment,
  type CalendarYearRow,
  type PublishingHeatmap,
} from "../../../lib/publishing-calendar.js";
import {
  buildPublishingHighlights,
  formatCompactCount,
  formatSharePercent,
  summarizeWritingRhythm,
} from "../../../lib/publishing-share-card.js";
import { toPublicPath } from "../../../lib/url.js";
import { Icon } from "../../shared/Icon.js";
import { getPublishingLabels } from "./publishing-labels.js";
import {
  PUBLISHING_FORMATS,
  type PublishingCounts,
  type PublishingFormat,
  type PublishingMonth,
  type PublishingReport,
} from "../../../services/publishing.js";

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

interface Props {
  /** This page, for the year links. */
  path: string;
  /** The Archive, for the format links. */
  archivePath: string;
  /** Optional site path prefix, for collection links. */
  sitePathPrefix?: string;
  report: PublishingReport;
}

/** Archive filters that list the posts one format row counts. */
const ARCHIVE_FILTERS: Record<PublishingFormat, Record<string, string>> = {
  titled: { format: "note", title: "any" },
  untitled: { format: "note", title: "none" },
  link: { format: "link" },
  quote: { format: "quote" },
};

/** A count as a share of the column's largest, as a CSS percentage. */
function shareOf(value: number, peak: number): string {
  if (peak <= 0 || value <= 0) return "0%";
  return `${Math.round((value / peak) * 1000) / 10}%`;
}

/** A count as a unitless 0–1 ratio for CSS `calc()` bar widths. */
function ratioOf(value: number, peak: number): string {
  if (peak <= 0 || value <= 0) return "0";
  return String(Math.round((value / peak) * 1000) / 1000);
}

function utcDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
}

/**
 * The publishing heatmap. A year, or an all-time span of up to a year, is
 * drawn as days, one column per week, Monday at the top, in segments of up
 * to six or seven months so a phone can stack them and keep each day large
 * enough to see; wider screens set them side by side. Longer all-time spans
 * are drawn as one row per year and one column per month.
 */
function Heatmap({ heatmap }: { heatmap: PublishingHeatmap }) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const tracks =
    heatmap.kind === "months"
      ? []
      : heatmap.segments.map((segment) => `${segment.columns}fr`);
  // A lone segment of a short span keeps the width of a half year.
  const halves = tracks.length === 1 ? [...tracks, tracks[0] ?? "1fr"] : tracks;
  return (
    <figure
      class="publishing-calendar"
      data-heatmap={heatmap.kind}
      style={halves.length > 0 ? `--halves:${halves.join(" ")}` : undefined}
    >
      <div class="publishing-calendar-head">
        <span class="publishing-calendar-title">{labels.calendar}</span>
        <span class="publishing-calendar-legend" aria-hidden="true">
          {LEGEND_LEVELS.map((level) => (
            <span data-level={String(level)} />
          ))}
        </span>
      </div>
      {heatmap.kind === "months" ? (
        <MonthMatrix rows={heatmap.rows} />
      ) : (
        <DaySegments
          segments={heatmap.segments}
          withYear={heatmap.kind === "span"}
        />
      )}
      <figcaption>
        {i18n._(
          msg({
            message: "Darker squares show more posts.",
            comment: "@context: Publishing calendar legend",
          }),
        )}
      </figcaption>
    </figure>
  );
}

function DaySegments({
  segments,
  withYear,
}: {
  segments: CalendarSegment[];
  /** Name the year in each day's readout, for a span that crosses one. */
  withYear: boolean;
}) {
  const { i18n } = useLingui();
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const dayName = new Intl.DateTimeFormat(i18n.locale, {
    ...(withYear ? { year: "numeric" } : {}),
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  return (
    <div class="publishing-halves" aria-hidden="true">
      {segments.map((segment) => (
        <div style={`--columns:${segment.columns}`}>
          <div class="publishing-months">
            {segment.months.map((month) => (
              <span
                style={`grid-column:${month.columnStart} / ${month.columnEnd}`}
              >
                {monthName.format(month.date)}
              </span>
            ))}
          </div>
          <div class="publishing-grid">
            {segment.cells
              .filter((cell) => cell.counted)
              .map((cell) => (
                <span
                  data-level={String(cell.level)}
                  data-label={i18n._(
                    msg({
                      message:
                        "{date}: {posts, plural, one {# post} other {# posts}}, {words, plural, one {# word} other {# words}}",
                      comment:
                        "@context: Tooltip on one day of the publishing calendar; {date} is a date like Mar 14, or Mar 14, 2025 when the calendar spans two years",
                    }),
                    {
                      date: dayName.format(utcDate(cell.date)),
                      posts: cell.posts,
                      words: cell.words,
                    },
                  )}
                  style={`grid-row:${cell.row};grid-column:${cell.column}`}
                />
              ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * All time as years × months: a row per year, January to December, each
 * month a tile with its post count printed on it. Months before the first
 * post's and after this one are drawn as not counted: a faint dot, never a
 * month without posts.
 */
function MonthMatrix({ rows }: { rows: CalendarYearRow[] }) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  // Twelve short names do not fit over a phone's tiles: "J", "F", "M" do.
  const narrowMonthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "narrow",
    timeZone: "UTC",
  });
  const monthYearName = new Intl.DateTimeFormat(i18n.locale, {
    year: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return (
    <div class="publishing-matrix" aria-hidden="true">
      <span />
      {(rows[0]?.months ?? []).map((month) => (
        <span class="publishing-matrix-month">
          <span class="publishing-matrix-month-short">
            {monthName.format(month.date)}
          </span>
          <span class="publishing-matrix-month-narrow">
            {narrowMonthName.format(month.date)}
          </span>
        </span>
      ))}
      {rows.map((row) => (
        <>
          <span class="publishing-matrix-year">{row.year}</span>
          {row.months.map((month) =>
            month.counted ? (
              <span
                class="publishing-matrix-cell"
                data-level={String(month.level)}
                data-label={labels.formatMonthSummary(
                  monthYearName.format(month.date),
                  month.posts,
                  month.words,
                )}
              >
                {month.posts > 0 && (
                  <span class="publishing-matrix-count">
                    {formatCompactCount(month.posts)}
                  </span>
                )}
              </span>
            ) : (
              <span class="publishing-matrix-cell" data-future="" />
            ),
          )}
        </>
      ))}
    </div>
  );
}

function Highlights({ report }: { report: PublishingReport }) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const isAll = report.year === null;
  const highlights = buildPublishingHighlights(report);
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

  return (
    <dl class="publishing-highlights">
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
            <span class="publishing-highlight-sub">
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
            <span class="publishing-highlight-sub">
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
            <span class="publishing-highlight-sub">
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
}

function WritingRhythm({ hours }: { hours: number[] }) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const summary = summarizeWritingRhythm(hours);
  if (!summary) return null;
  const peak = summary.peakCount;

  return (
    <figure class="publishing-rhythm">
      <div class="publishing-rhythm-head">
        <span class="publishing-rhythm-title">{labels.writingRhythm}</span>
        <span class="publishing-rhythm-summary">
          {labels.formatRhythmSummary(summary)}
        </span>
      </div>
      <div class="publishing-rhythm-bars" aria-hidden="true">
        {hours.map((count, hour) => (
          <div
            class="publishing-rhythm-slot"
            data-label={labels.formatHourPosts(hour, count)}
          >
            <span
              class="publishing-rhythm-bar"
              data-peak={peak > 0 && count === peak ? "" : undefined}
              data-zero={count === 0 ? "" : undefined}
              style={`--bar:${shareOf(count, peak)}`}
            />
          </div>
        ))}
      </div>
      <div class="publishing-rhythm-axis" aria-hidden="true">
        {RHYTHM_TICKS.map((tick) => (
          <span>{tick}</span>
        ))}
      </div>
    </figure>
  );
}

interface FormatItem extends PublishingCounts {
  key: PublishingFormat;
  label: string;
  href: string;
}

function FormatBreakdown({
  heading,
  totalPosts,
  items,
}: {
  heading: string;
  totalPosts: number;
  items: FormatItem[];
}) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  return (
    <section class="settings-stats-section publishing-formats">
      <h2 class="settings-stats-heading">{heading}</h2>
      <div class="publishing-format-strip" aria-hidden="true">
        {items
          .filter((item) => item.posts > 0)
          .map((item) => (
            <span
              class="publishing-format-seg"
              data-format={item.key}
              style={`flex-grow:${item.posts}`}
            />
          ))}
      </div>
      <div class="publishing-format-legend">
        {items.map((item) => (
          <a
            class="publishing-format-item"
            href={item.href}
            data-zero={item.posts === 0 ? "" : undefined}
          >
            <span class="publishing-format-row">
              <span
                class="publishing-format-dot"
                data-format={item.key}
                aria-hidden="true"
              />
              <span class="publishing-format-name">{item.label}</span>
              <span class="publishing-format-pct">
                {formatSharePercent(item.posts, totalPosts)}
              </span>
            </span>
            <span class="publishing-format-detail">
              {labels.formatPosts(item.posts)}
              {" · "}
              {labels.formatWords(item.words)}
            </span>
          </a>
        ))}
      </div>
    </section>
  );
}

type RankedTone = "collections" | "domains" | "quotes";

interface RankedRow {
  label: string;
  posts: number;
  href?: string;
}

function RankedSection({
  heading,
  tone,
  rows,
}: {
  heading: string;
  tone: RankedTone;
  rows: RankedRow[];
}) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const number = new Intl.NumberFormat(i18n.locale).format;
  const peak = Math.max(0, ...rows.map((row) => row.posts));
  const hasDistinctPeak =
    peak > 0 && rows.length > 1 && rows.some((row) => row.posts < peak);
  return (
    <section class="settings-stats-section">
      <div class="publishing-section-head">
        <h2 class="settings-stats-heading">{heading}</h2>
        <span class="publishing-section-unit">{labels.posts}</span>
      </div>
      <ol class="publishing-ranked-list" data-tone={tone}>
        {rows.map((row, index) => {
          const isPeak = hasDistinctPeak && row.posts === peak;
          return (
            <li
              class="publishing-ranked-item"
              data-peak={isPeak ? "" : undefined}
            >
              <span class="publishing-ranked-index" aria-hidden="true">
                {String(index + 1).padStart(2, "0")}
              </span>
              <div class="publishing-ranked-body">
                <div class="publishing-ranked-meta">
                  <span class="publishing-ranked-label">
                    {row.href ? (
                      <a class="settings-stats-link" href={row.href}>
                        {row.label}
                      </a>
                    ) : (
                      row.label
                    )}
                  </span>
                  <span class="publishing-ranked-count">
                    {number(row.posts)}
                  </span>
                </div>
                <div class="publishing-ranked-track" aria-hidden="true">
                  <span
                    class="publishing-ranked-fill"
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
}

/**
 * Twelve-month mirror dual-bar chart: posts rise above the month axis in ink,
 * while words extend below in botanical sage so high-frequency months and
 * long-form months contrast at a glance.
 */
function MonthlyMirrorChart({
  year,
  months,
}: {
  year: number;
  months: PublishingMonth[];
}) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const byMonth = new Map(months.map((m) => [m.month, m]));
  const peakPosts = Math.max(0, ...months.map((m) => m.posts));
  const peakWords = Math.max(0, ...months.map((m) => m.words));
  const hasDistinctPostPeak =
    peakPosts > 0 && months.some((m) => m.posts > 0 && m.posts < peakPosts);
  const hasDistinctWordPeak =
    peakWords > 0 && months.some((m) => m.words > 0 && m.words < peakWords);

  return (
    <section class="settings-stats-section">
      <figure class="publishing-monthly">
        <div class="publishing-monthly-head">
          <h2 class="publishing-monthly-title">{labels.byMonth}</h2>
          <div class="publishing-monthly-legend" aria-hidden="true">
            <span>
              <i class="publishing-key-swatch" data-metric="posts" />
              {labels.posts}
            </span>
            <span>
              <i class="publishing-key-swatch" data-metric="words" />
              {labels.words}
            </span>
          </div>
        </div>
        <div class="publishing-monthly-grid">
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
                class="publishing-monthly-col"
                data-future={future ? "" : undefined}
                data-zero={!future && posts === 0 ? "" : undefined}
                data-label={
                  future
                    ? undefined
                    : labels.formatMonthSummary(monthLabel, posts, words)
                }
              >
                <div class="publishing-monthly-upper" aria-hidden="true">
                  {!future && posts > 0 && (
                    <span
                      class="publishing-monthly-val"
                      data-peak={postPeak ? "" : undefined}
                    >
                      {formatCompactCount(posts)}
                    </span>
                  )}
                  <span
                    class="publishing-monthly-bar"
                    data-metric="posts"
                    data-peak={postPeak ? "" : undefined}
                    data-zero={posts === 0 ? "" : undefined}
                    style={`--bar:${shareOf(posts, peakPosts)}`}
                  />
                </div>
                <span class="publishing-monthly-label">{monthLabel}</span>
                <div class="publishing-monthly-lower" aria-hidden="true">
                  <span
                    class="publishing-monthly-bar"
                    data-metric="words"
                    data-peak={wordPeak ? "" : undefined}
                    data-zero={words === 0 ? "" : undefined}
                    style={`--bar:${shareOf(words, peakWords)}`}
                  />
                  {!future && words > 0 && (
                    <span
                      class="publishing-monthly-val"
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
      </figure>
    </section>
  );
}

interface YearRow extends PublishingCounts {
  year: number;
  href?: string;
  current?: boolean;
}

function YearlyBreakdown({
  heading,
  rows,
}: {
  heading: string;
  rows: YearRow[];
}) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const peakPosts = Math.max(0, ...rows.map((row) => row.posts));
  const peakWords = Math.max(0, ...rows.map((row) => row.words));
  const hasDistinctPostPeak =
    peakPosts > 0 &&
    rows.length > 1 &&
    rows.some((row) => row.posts < peakPosts);
  const hasDistinctWordPeak =
    peakWords > 0 &&
    rows.length > 1 &&
    rows.some((row) => row.words < peakWords);

  return (
    <section class="settings-stats-section">
      <div class="publishing-section-head">
        <h2 class="settings-stats-heading">{heading}</h2>
        <div class="publishing-monthly-legend" aria-hidden="true">
          <span>
            <i class="publishing-key-swatch" data-metric="posts" />
            {labels.posts}
          </span>
          <span>
            <i class="publishing-key-swatch" data-metric="words" />
            {labels.words}
          </span>
        </div>
      </div>
      <ol class="publishing-yearly-list">
        {rows.map((row) => {
          const postPeak = hasDistinctPostPeak && row.posts === peakPosts;
          const wordPeak = hasDistinctWordPeak && row.words === peakWords;
          const inner = (
            <>
              <span class="publishing-yearly-year">{row.year}</span>
              <div class="publishing-yearly-bars">
                <div class="publishing-yearly-track">
                  <span
                    class="publishing-yearly-bar"
                    data-metric="posts"
                    data-peak={postPeak ? "" : undefined}
                    data-zero={row.posts === 0 ? "" : undefined}
                    style={`--ratio:${ratioOf(row.posts, peakPosts)}`}
                    aria-hidden="true"
                  />
                  <span
                    class="publishing-yearly-val"
                    data-peak={postPeak ? "" : undefined}
                    data-zero={row.posts === 0 ? "" : undefined}
                  >
                    {labels.formatPosts(row.posts)}
                  </span>
                </div>
                <div class="publishing-yearly-track">
                  <span
                    class="publishing-yearly-bar"
                    data-metric="words"
                    data-peak={wordPeak ? "" : undefined}
                    data-zero={row.words === 0 ? "" : undefined}
                    style={`--ratio:${ratioOf(row.words, peakWords)}`}
                    aria-hidden="true"
                  />
                  <span
                    class="publishing-yearly-val"
                    data-peak={wordPeak ? "" : undefined}
                    data-zero={row.words === 0 ? "" : undefined}
                  >
                    {labels.formatWords(row.words)}
                  </span>
                </div>
              </div>
            </>
          );

          return (
            <li
              class="publishing-yearly-item"
              aria-current={row.current ? "page" : undefined}
              data-zero={row.posts === 0 ? "" : undefined}
            >
              {row.href ? (
                <a class="publishing-yearly-row" href={row.href}>
                  {inner}
                </a>
              ) : (
                <div class="publishing-yearly-row">{inner}</div>
              )}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function PublishingContent({
  path,
  archivePath,
  sitePathPrefix = "",
  report,
}: Props) {
  const { i18n } = useLingui();
  const number = new Intl.NumberFormat(i18n.locale).format;
  const isAll = report.year === null;
  const hasMultipleYears = report.years.length > 1;
  const yearHref = (year: number | "all") => `${path}?year=${year}`;
  const archiveHref = (filters: Record<string, string>) =>
    `${archivePath}?${new URLSearchParams(
      report.year === null
        ? filters
        : { ...filters, year: String(report.year) },
    )}`;
  const labels = getPublishingLabels(i18n);
  const heatmap = layoutPublishingHeatmap(report);
  const hasArchive = report.years.some((year) => year.posts > 0);
  const previous =
    report.year !== null && report.year > report.firstYear
      ? report.year - 1
      : null;
  const next =
    report.year !== null && report.year < report.currentYear
      ? report.year + 1
      : null;
  const formatItems: FormatItem[] = PUBLISHING_FORMATS.map((key) => ({
    key,
    label: labels.formats[key],
    href: archiveHref(ARCHIVE_FILTERS[key]),
    ...report.formats[key],
  }));
  const byYearRows: YearRow[] = report.years.map((year) => ({
    year: year.year,
    href: year.year === report.year ? undefined : yearHref(year.year),
    current: year.year === report.year,
    posts: year.posts,
    words: year.words,
  }));

  return (
    <div class="settings-stats publishing-stats">
      <header class="settings-stats-header">
        <h1 class="settings-stats-title">{labels.title}</h1>
      </header>
      <div class="publishing-overview">
        <div class="publishing-toolbar">
          <nav
            class="settings-stats-windows publishing-years"
            aria-label={i18n._(
              msg({
                message: "Year",
                comment:
                  "@context: Accessible name of the publishing stats year switcher",
              }),
            )}
          >
            <span class="publishing-year-stepper">
              {previous === null ? (
                <span class="settings-stats-window" aria-hidden="true">
                  ‹
                </span>
              ) : (
                <a
                  class="settings-stats-window"
                  href={yearHref(previous)}
                  aria-label={i18n._(
                    msg({
                      message: "Previous year",
                      comment:
                        "@context: Publishing stats year switcher button",
                    }),
                  )}
                >
                  ‹
                </a>
              )}
              {isAll ? (
                <a
                  class="settings-stats-window publishing-year-label"
                  href={yearHref(report.currentYear)}
                >
                  {report.currentYear}
                </a>
              ) : hasMultipleYears ? (
                <span
                  class="settings-stats-window publishing-year-label"
                  aria-current="page"
                >
                  <strong>{report.year}</strong>
                </span>
              ) : (
                <strong>{report.year}</strong>
              )}
              {next === null ? (
                <span class="settings-stats-window" aria-hidden="true">
                  ›
                </span>
              ) : (
                <a
                  class="settings-stats-window"
                  href={yearHref(next)}
                  aria-label={i18n._(
                    msg({
                      message: "Next year",
                      comment:
                        "@context: Publishing stats year switcher button",
                    }),
                  )}
                >
                  ›
                </a>
              )}
            </span>
            {hasMultipleYears && (
              <a
                class="settings-stats-window publishing-all-tab"
                href={yearHref("all")}
                aria-current={isAll ? "page" : undefined}
              >
                {labels.all}
              </a>
            )}
          </nav>
          {report.posts > 0 && (
            <button
              type="button"
              class="btn-sm-outline shrink-0"
              data-publishing-share={`${path}/card?year=${report.year ?? "all"}`}
            >
              <Icon name="share" />
              {i18n._(
                msg({
                  message: "Share as image",
                  comment:
                    "@context: Button on the publishing stats page that saves or shares the year's stats as a picture",
                }),
              )}
            </button>
          )}
        </div>
        <dl class="publishing-totals">
          {[
            [labels.posts, report.posts] as const,
            [labels.words, report.words] as const,
            [labels.activeDays, report.activeDays] as const,
          ].map(([name, value]) => (
            <div>
              <dt>{name}</dt>
              <dd>{number(value)}</dd>
            </div>
          ))}
        </dl>
        {heatmap && <Heatmap heatmap={heatmap} />}
        {report.posts > 0 && (
          <>
            <Highlights report={report} />
            <WritingRhythm hours={report.hours} />
          </>
        )}
      </div>
      {report.posts > 0 ? (
        <>
          <FormatBreakdown
            heading={labels.byFormat}
            totalPosts={report.posts}
            items={formatItems}
          />
          {report.topCollections.length > 0 && (
            <RankedSection
              heading={labels.topCollections}
              tone="collections"
              rows={report.topCollections.map((col) => ({
                label: col.title,
                posts: col.posts,
                href: col.slug
                  ? toPublicPath(`/${col.slug}`, sitePathPrefix)
                  : undefined,
              }))}
            />
          )}
          {report.topDomains.length > 0 && (
            <RankedSection
              heading={labels.topDomains}
              tone="domains"
              rows={report.topDomains.map((domain) => ({
                label: domain.label,
                posts: domain.posts,
              }))}
            />
          )}
          {report.topQuoteAuthors.length > 0 && (
            <RankedSection
              heading={labels.topQuoteAuthors}
              tone="quotes"
              rows={report.topQuoteAuthors.map((author) => ({
                label: author.label,
                posts: author.posts,
              }))}
            />
          )}
          {report.year !== null && (
            <MonthlyMirrorChart year={report.year} months={report.months} />
          )}
          {(isAll || hasMultipleYears) && (
            <YearlyBreakdown heading={labels.byYear} rows={byYearRows} />
          )}
        </>
      ) : (
        <>
          <p class="text-sm text-muted-foreground">
            {!isAll && hasArchive
              ? i18n._(
                  msg({
                    message:
                      "Nothing published in {year}. Pick another year above.",
                    comment:
                      "@context: Publishing stats for a year without posts",
                  }),
                  { year: String(report.year) },
                )
              : i18n._(
                  msg({
                    message:
                      "Nothing published yet. Counts appear here after your first post.",
                    comment: "@context: Publishing stats before the first post",
                  }),
                )}
          </p>
          {!isAll && hasMultipleYears && (
            <YearlyBreakdown heading={labels.byYear} rows={byYearRows} />
          )}
        </>
      )}
      <footer class="publishing-footer">
        <p class="text-sm text-muted-foreground">
          {i18n._(
            msg({
              message:
                "Includes replies and private posts. Words include titles, body text, and quoted text, not URLs or quote authors.",
              comment: "@context: Publishing stats counting rules",
            }),
          )}
        </p>
      </footer>
    </div>
  );
}
