import { msg } from "@lingui/core/macro";
import { useLingui } from "../../../i18n/context.js";
import { layoutPublishingCalendar } from "../../../lib/publishing-calendar.js";
import {
  buildPublishingHighlights,
  summarizeWritingRhythm,
} from "../../../lib/publishing-share-card.js";
import { toPublicPath } from "../../../lib/url.js";
import { Icon } from "../../shared/Icon.js";
import { getPublishingLabels } from "./publishing-labels.js";
import type {
  PublishingCounts,
  PublishingFormat,
  PublishingReport,
} from "../../../services/publishing.js";

const LEGEND_LEVELS = [0, 1, 2, 3, 4] as const;
const RHYTHM_TICKS = ["00", "06", "12", "18", "24"] as const;

interface Props {
  /** This page, for the year links. */
  path: string;
  /** The Archive, for the format links. */
  archivePath: string;
  /** Optional site path prefix, for collection links. */
  sitePathPrefix?: string;
  report: PublishingReport;
}

interface Row extends PublishingCounts {
  label: string;
  href?: string;
  current?: boolean;
}

/** Archive filters that list the posts one format row counts. */
const ARCHIVE_FILTERS: Record<PublishingFormat, Record<string, string>> = {
  titled: { format: "note", title: "any" },
  untitled: { format: "note", title: "none" },
  link: { format: "link" },
  quote: { format: "quote" },
};

/** A count as a share of the column's largest, as a CSS width. */
function shareOf(value: number, peak: number): string {
  if (peak <= 0) return "0%";
  return `${Math.round((value / peak) * 1000) / 10}%`;
}

function utcDate(day: string): Date {
  const [year, month, date] = day.split("-").map(Number);
  return new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
}

function CountsTable({ heading, rows }: { heading: string; rows: Row[] }) {
  const { i18n } = useLingui();
  const labels = getPublishingLabels(i18n);
  const number = new Intl.NumberFormat(i18n.locale).format;
  const peakPosts = Math.max(0, ...rows.map((row) => row.posts));
  const peakWords = Math.max(0, ...rows.map((row) => row.words));
  return (
    <section class="settings-stats-section">
      <h2 class="settings-stats-heading">{heading}</h2>
      <table class="publishing-table">
        <thead>
          <tr>
            <th scope="col">
              <span class="sr-only">{heading}</span>
            </th>
            <th scope="col">{labels.posts}</th>
            <th scope="col">{labels.words}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              aria-current={row.current ? "true" : undefined}
              data-zero={row.posts === 0 ? "" : undefined}
            >
              <th scope="row">
                {row.href ? (
                  <a class="settings-stats-link" href={row.href}>
                    {row.label}
                  </a>
                ) : (
                  row.label
                )}
              </th>
              <td
                data-peak={
                  peakPosts > 0 && row.posts === peakPosts ? "" : undefined
                }
                data-zero={row.posts === 0 ? "" : undefined}
                style={`--share:${shareOf(row.posts, peakPosts)}`}
              >
                {number(row.posts)}
              </td>
              <td
                data-peak={
                  peakWords > 0 && row.words === peakWords ? "" : undefined
                }
                data-zero={row.words === 0 ? "" : undefined}
                style={`--share:${shareOf(row.words, peakWords)}`}
              >
                {number(row.words)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

/**
 * A year of days, one column per week, Monday at the top. The year is drawn
 * as two halves, January to June and July to December, so a phone can stack
 * them and keep each day large enough to see; wider screens set them side by
 * side.
 */
function Calendar({
  year,
  days,
}: {
  year: number;
  days: PublishingReport["days"];
}) {
  const { i18n } = useLingui();
  const halves = layoutPublishingCalendar(year, days);
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const dayName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const labels = getPublishingLabels(i18n);
  return (
    <figure
      class="publishing-calendar"
      style={`--halves:${halves.map((half) => `${half.columns}fr`).join(" ")}`}
    >
      <div class="publishing-calendar-head">
        <span class="publishing-calendar-title">{labels.calendar}</span>
        <span class="publishing-calendar-legend" aria-hidden="true">
          {LEGEND_LEVELS.map((level) => (
            <span data-level={String(level)} />
          ))}
        </span>
      </div>
      <div class="publishing-halves" aria-hidden="true">
        {halves.map((half) => (
          <div style={`--columns:${half.columns}`}>
            <div class="publishing-months">
              {half.months.map((month) => (
                <span
                  style={`grid-column:${month.columnStart} / ${month.columnEnd}`}
                >
                  {monthName.format(month.date)}
                </span>
              ))}
            </div>
            <div class="publishing-grid">
              {half.cells
                .filter((cell) => cell.counted)
                .map((cell) => (
                  <span
                    data-level={String(cell.level)}
                    data-label={i18n._(
                      msg({
                        message:
                          "{date}: {posts, plural, one {# post} other {# posts}}, {words, plural, one {# word} other {# words}}",
                        comment:
                          "@context: Tooltip on one day of the publishing calendar; {date} is a date like Mar 14",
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

interface RankedRow {
  label: string;
  posts: number;
  href?: string;
}

function RankedTable({
  heading,
  rows,
}: {
  heading: string;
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
      <h2 class="settings-stats-heading">{heading}</h2>
      <table class="publishing-table publishing-ranked-table">
        <thead>
          <tr>
            <th scope="col">
              <span class="sr-only">{heading}</span>
            </th>
            <th scope="col">{labels.posts}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr>
              <th scope="row">
                {row.href ? (
                  <a class="settings-stats-link" href={row.href}>
                    {row.label}
                  </a>
                ) : (
                  row.label
                )}
              </th>
              <td
                data-peak={
                  hasDistinctPeak && row.posts === peak ? "" : undefined
                }
                style={`--share:${shareOf(row.posts, peak)}`}
              >
                {number(row.posts)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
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
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const hasArchive = report.years.some((year) => year.posts > 0);
  const previous =
    report.year !== null && report.year > report.firstYear
      ? report.year - 1
      : null;
  const next =
    report.year !== null && report.year < report.currentYear
      ? report.year + 1
      : null;
  const byFormatRows = (["titled", "untitled", "link", "quote"] as const).map(
    (key) => ({
      label: labels.formats[key],
      href: archiveHref(ARCHIVE_FILTERS[key]),
      ...report.formats[key],
    }),
  );
  const byYearRows = report.years.map((year) => ({
    label: String(year.year),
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
        {report.year !== null && (
          <Calendar year={report.year} days={report.days} />
        )}
        {report.posts > 0 && (
          <>
            <Highlights report={report} />
            <WritingRhythm hours={report.hours} />
          </>
        )}
      </div>
      {isAll ? (
        report.posts > 0 ? (
          <>
            <CountsTable heading={labels.byYear} rows={byYearRows} />
            <CountsTable heading={labels.byFormat} rows={byFormatRows} />
          </>
        ) : (
          <p class="text-sm text-muted-foreground">
            {i18n._(
              msg({
                message:
                  "Nothing published yet. Counts appear here after your first post.",
                comment: "@context: Publishing stats before the first post",
              }),
            )}
          </p>
        )
      ) : (
        <>
          {report.posts > 0 ? (
            <>
              <CountsTable heading={labels.byFormat} rows={byFormatRows} />
              <CountsTable
                heading={labels.byMonth}
                rows={report.months.map((month) => ({
                  label: monthName.format(utcDate(`${month.month}-01`)),
                  posts: month.posts,
                  words: month.words,
                }))}
              />
            </>
          ) : (
            <p class="text-sm text-muted-foreground">
              {hasArchive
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
                      comment:
                        "@context: Publishing stats before the first post",
                    }),
                  )}
            </p>
          )}
          {hasMultipleYears && (
            <CountsTable heading={labels.byYear} rows={byYearRows} />
          )}
        </>
      )}
      {report.topCollections.length > 0 && (
        <RankedTable
          heading={labels.topCollections}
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
        <RankedTable
          heading={labels.topDomains}
          rows={report.topDomains.map((domain) => ({
            label: domain.label,
            posts: domain.posts,
          }))}
        />
      )}
      {report.topQuoteAuthors.length > 0 && (
        <RankedTable
          heading={labels.topQuoteAuthors}
          rows={report.topQuoteAuthors.map((author) => ({
            label: author.label,
            posts: author.posts,
          }))}
        />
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
