import { msg } from "@lingui/core/macro";
import { useLingui } from "../../../i18n/context.js";
import type {
  PublishingCounts,
  PublishingFormat,
  PublishingReport,
} from "../../../services/publishing.js";

interface Props {
  /** This page, for the year links. */
  path: string;
  /** The Archive, for the format links. */
  archivePath: string;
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

/** Monday-first weekday, 0 to 6. */
function weekday(day: string): number {
  return (utcDate(day).getUTCDay() + 6) % 7;
}

function CountsTable({ heading, rows }: { heading: string; rows: Row[] }) {
  const { i18n } = useLingui();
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
            <th scope="col">
              {i18n._(
                msg({
                  message: "Posts",
                  comment: "@context: Number of published posts",
                }),
              )}
            </th>
            <th scope="col">
              {i18n._(
                msg({
                  message: "Words",
                  comment: "@context: Word count for published posts",
                }),
              )}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr aria-current={row.current ? "true" : undefined}>
              <th scope="row">
                {row.href ? (
                  <a class="settings-stats-link" href={row.href}>
                    {row.label}
                  </a>
                ) : (
                  row.label
                )}
              </th>
              <td style={`--share:${shareOf(row.posts, peakPosts)}`}>
                {number(row.posts)}
              </td>
              <td style={`--share:${shareOf(row.words, peakWords)}`}>
                {number(row.words)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

const DAY_MS = 86400000;

/**
 * A year of days, one column per week, Monday at the top. The year is drawn
 * as two halves, January to June and July to December, so a phone can stack
 * them and keep each day large enough to see; wider screens set them side by
 * side.
 */
function Calendar({ report }: { report: PublishingReport }) {
  const { i18n } = useLingui();
  const peak = Math.max(1, ...report.days.map((day) => day.posts));
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const dayName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const halves = [0, 6].map((firstMonth) => {
    const start = Date.UTC(report.year, firstMonth, 1);
    const length = (Date.UTC(report.year, firstMonth + 6, 1) - start) / DAY_MS;
    const offset = weekday(
      `${report.year}-${String(firstMonth + 1).padStart(2, "0")}-01`,
    );
    const columns = Math.ceil((offset + length) / 7);
    // Each month's label starts over the week that holds its first day.
    const monthStarts = Array.from({ length: 6 }, (_, month) => {
      const index =
        (Date.UTC(report.year, firstMonth + month, 1) - start) / DAY_MS;
      return Math.floor((offset + index) / 7) + 1;
    });
    const days = report.days.filter((day) => {
      const at = utcDate(day.date).getTime();
      return at >= start && at < start + length * DAY_MS;
    });
    return { firstMonth, offset, columns, monthStarts, days };
  });
  return (
    <figure
      class="publishing-calendar"
      style={`--halves:${halves.map((half) => `${half.columns}fr`).join(" ")}`}
    >
      <div class="publishing-halves" aria-hidden="true">
        {halves.map((half) => (
          <div style={`--columns:${half.columns}`}>
            <div class="publishing-months">
              {half.monthStarts.map((start, month) => (
                <span
                  style={`grid-column:${start} / ${half.monthStarts[month + 1] ?? half.columns + 1}`}
                >
                  {monthName.format(
                    Date.UTC(report.year, half.firstMonth + month, 1),
                  )}
                </span>
              ))}
            </div>
            <div class="publishing-grid">
              {half.days.map((day, index) => (
                <span
                  data-label={i18n._(
                    msg({
                      message:
                        "{date}: {posts, plural, one {# post} other {# posts}}, {words, plural, one {# word} other {# words}}",
                      comment:
                        "@context: Tooltip on one day of the publishing calendar; {date} is a date like Mar 14",
                    }),
                    {
                      date: dayName.format(utcDate(day.date)),
                      posts: day.posts,
                      words: day.words,
                    },
                  )}
                  style={`grid-row:${((index + half.offset) % 7) + 1};grid-column:${Math.floor((index + half.offset) / 7) + 1};--intensity:${day.posts ? 25 + (75 * day.posts) / peak : 0}%`}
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

export function PublishingContent({ path, archivePath, report }: Props) {
  const { i18n } = useLingui();
  const number = new Intl.NumberFormat(i18n.locale).format;
  const yearHref = (year: number) => `${path}?year=${year}`;
  const archiveHref = (filters: Record<string, string>) =>
    `${archivePath}?${new URLSearchParams({ ...filters, year: String(report.year) })}`;
  const formatLabels: Record<PublishingFormat, string> = {
    titled: i18n._(
      msg({
        message: "Titled notes",
        comment: "@context: Publishing stats row - notes that have a title",
      }),
    ),
    untitled: i18n._(
      msg({
        message: "Untitled notes",
        comment: "@context: Publishing stats row - notes without a title",
      }),
    ),
    link: i18n._(
      msg({
        message: "Links",
        comment: "@context: Publishing stats row - link posts",
      }),
    ),
    quote: i18n._(
      msg({
        message: "Quotes",
        comment: "@context: Publishing stats row - quote posts",
      }),
    ),
  };
  const monthName = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const hasArchive = report.years.some((year) => year.posts > 0);
  const previous = report.year > report.firstYear ? report.year - 1 : null;
  const next = report.year < report.currentYear ? report.year + 1 : null;
  return (
    <div class="settings-stats">
      <header class="settings-stats-header">
        <h1 class="settings-stats-title">
          {i18n._(
            msg({
              message: "Publishing stats",
              comment: "@context: Publishing stats page title",
            }),
          )}
        </h1>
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
                  comment: "@context: Publishing stats year switcher button",
                }),
              )}
            >
              ‹
            </a>
          )}
          <strong>{report.year}</strong>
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
                  comment: "@context: Publishing stats year switcher button",
                }),
              )}
            >
              ›
            </a>
          )}
        </nav>
      </header>
      <dl class="publishing-totals">
        {[
          [
            i18n._(
              msg({
                message: "Posts",
                comment: "@context: Number of published posts",
              }),
            ),
            report.posts,
          ] as const,
          [
            i18n._(
              msg({
                message: "Words",
                comment: "@context: Word count for published posts",
              }),
            ),
            report.words,
          ] as const,
          [
            i18n._(
              msg({
                message: "Days published",
                comment: "@context: Number of days with published posts",
              }),
            ),
            report.activeDays,
          ] as const,
        ].map(([name, value]) => (
          <div>
            <dt>{name}</dt>
            <dd>{number(value)}</dd>
          </div>
        ))}
      </dl>
      <Calendar report={report} />
      {report.posts > 0 ? (
        <>
          <CountsTable
            heading={i18n._(
              msg({
                message: "By format",
                comment:
                  "@context: Publishing stats table of counts per post format",
              }),
            )}
            rows={(["titled", "untitled", "link", "quote"] as const).map(
              (key) => ({
                label: formatLabels[key],
                href: archiveHref(ARCHIVE_FILTERS[key]),
                ...report.formats[key],
              }),
            )}
          />
          <CountsTable
            heading={i18n._(
              msg({
                message: "By month",
                comment: "@context: Publishing stats table of counts per month",
              }),
            )}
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
                  comment: "@context: Publishing stats before the first post",
                }),
              )}
        </p>
      )}
      {report.years.length > 1 && (
        <CountsTable
          heading={i18n._(
            msg({
              message: "By year",
              comment: "@context: Publishing stats table of counts per year",
            }),
          )}
          rows={report.years.map((year) => ({
            label: String(year.year),
            href: year.year === report.year ? undefined : yearHref(year.year),
            current: year.year === report.year,
            posts: year.posts,
            words: year.words,
          }))}
        />
      )}
      <p class="text-sm text-muted-foreground">
        {i18n._(
          msg({
            message:
              "Includes replies and private posts. Words include titles, body text, and quoted text, not URLs or quote authors.",
            comment: "@context: Publishing stats counting rules",
          }),
        )}
      </p>
    </div>
  );
}
