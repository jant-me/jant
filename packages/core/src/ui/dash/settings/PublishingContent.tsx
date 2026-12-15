import { msg } from "@lingui/core/macro";
import { baseLocale, createI18n } from "../../../i18n/i18n.js";
import { getArchiveFormatLabels } from "../../shared/archive-labels.js";
import { useLingui } from "../../../i18n/context.js";

import type {
  PublishingQuery,
  PublishingReport,
} from "../../../services/publishing.js";

interface Props extends Pick<PublishingQuery, "format" | "period"> {
  path: string;
  report: PublishingReport;
}

export function PublishingContent({ path, report, period, format }: Props) {
  const { i18n } = useLingui();
  const number = new Intl.NumberFormat(i18n.locale).format;
  // Keep the public archive's vocabulary even on a localized dashboard.
  const formats = getArchiveFormatLabels(createI18n(baseLocale));
  const columns =
    format === "all"
      ? (["note", "link", "quote"] as const)
      : format === "note"
        ? (["titled", "untitled"] as const)
        : [];
  const compare = columns.length > 0;
  const periods = {
    day: i18n._(
      msg({
        message: "Daily",
        comment: "@context: Group published posts by day",
      }),
    ),
    week: i18n._(
      msg({
        message: "Weekly",
        comment: "@context: Group published posts by week",
      }),
    ),
    month: i18n._(
      msg({
        message: "Monthly",
        comment: "@context: Group published posts by month",
      }),
    ),
    year: i18n._(
      msg({
        message: "Yearly",
        comment: "@context: Group all published posts by year",
      }),
    ),
  };
  const posts = i18n._(
    msg({ message: "Posts", comment: "@context: Number of published posts" }),
  );
  const words = i18n._(
    msg({
      message: "Words",
      comment: "@context: Word count for published posts",
    }),
  );
  const active = i18n._(
    msg({
      message: "Days published",
      comment: "@context: Number of days with published posts",
    }),
  );
  const yearly = period === "year";
  const href = (changes: Record<string, string>) =>
    path +
    "?" +
    new URLSearchParams({
      format,
      period,
      year: String(report.year),
      ...changes,
    });
  const yearLink = (year: number, arrow: string) => (
    <a
      class="settings-stats-window"
      href={href({ year: String(year) })}
      aria-label={String(year)}
    >
      {arrow}
    </a>
  );
  const peak = Math.max(1, ...report.calendar.map((day) => day.posts));
  const maxPosts = Math.max(1, ...report.rows.map((row) => row.posts));
  const maxWords = Math.max(1, ...report.rows.map((row) => row.words));
  const offset = (new Date(Date.UTC(report.year, 0, 1)).getUTCDay() + 6) % 7;
  const monthLabel = new Intl.DateTimeFormat(i18n.locale, {
    month: "short",
    timeZone: "UTC",
  });
  const daysInYear =
    (Date.UTC(report.year + 1, 0, 1) - Date.UTC(report.year, 0, 1)) / 86400000;
  const dateLabel = (start: string, end: string) => {
    if (yearly) return start;
    if (period === "month") return start.slice(0, 7);
    if (period === "day") return start;
    return start.slice(5) + " – " + end.slice(5);
  };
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
        <div class="settings-stats-windows items-center">
          {yearly ? (
            i18n._(
              msg({
                message: "All time",
                comment: "@context: Yearly stats cover all published posts",
              }),
            )
          ) : (
            <>
              {report.year > report.firstYear && yearLink(report.year - 1, "←")}
              <strong>{report.year}</strong>
              {report.year < report.currentYear &&
                yearLink(report.year + 1, "→")}
            </>
          )}
        </div>
      </header>
      <nav class="settings-stats-windows flex-wrap" aria-label={formats.all}>
        {Object.entries(formats).map(([key, label]) => (
          <a
            class="settings-stats-window"
            href={href({ format: key })}
            aria-current={format === key ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      <dl class="publishing-totals">
        {[
          [posts, number(report.posts)],
          [words, number(report.words)],
          [active, number(report.activeDays)],
        ].map(([name, value]) => (
          <div>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {!yearly && (
        <figure class="publishing-calendar">
          <div class="publishing-months">
            {Array.from({ length: 12 }, (_, index) => (
              <span>{monthLabel.format(Date.UTC(report.year, index, 1))}</span>
            ))}
          </div>
          <div
            class="publishing-grid"
            style={`--columns:${Math.ceil((offset + daysInYear) / 7)}`}
          >
            {report.calendar.map((day, index) => {
              const label = `${day.start} · ${posts} ${number(day.posts)} · ${words} ${number(day.words)}`;
              return (
                <span
                  data-label={label}
                  tabindex={-1}
                  style={`grid-row:${((index + offset) % 7) + 1};grid-column:${Math.floor((index + offset) / 7) + 1};--intensity:${day.posts ? 25 + (75 * day.posts) / peak : 0}%`}
                />
              );
            })}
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
      )}
      <section class="settings-stats-section publishing-results">
        <div class="publishing-controls">
          <nav class="settings-stats-windows">
            {Object.entries(periods).map(([key, label]) => (
              <a
                class="settings-stats-window"
                href={href({ period: key })}
                aria-current={period === key ? "page" : undefined}
              >
                {label}
              </a>
            ))}
          </nav>
          {compare && report.posts > 0 && (
            <div class="publishing-metric">
              <label>
                <input
                  class="sr-only"
                  type="radio"
                  name="metric"
                  value="posts"
                  checked
                />
                {posts}
              </label>
              <label>
                <input
                  class="sr-only"
                  type="radio"
                  name="metric"
                  value="words"
                />
                {words}
              </label>
            </div>
          )}
        </div>
        {report.posts === 0 ? (
          <p class="text-muted-foreground">
            {i18n._(
              msg({
                message:
                  "No posts for this selection. Try another format or year.",
                comment: "@context: Empty publishing stats",
              }),
            )}
          </p>
        ) : (
          <div class={compare ? "publishing-scroll" : undefined}>
            <table
              class={
                compare
                  ? "publishing-table publishing-compare"
                  : "publishing-table"
              }
            >
              <thead>
                <tr>
                  <th>
                    {i18n._(
                      msg({
                        message: "Period",
                        comment: "@context: Publishing stats date column",
                      }),
                    )}
                  </th>
                  {compare ? (
                    <>
                      <th scope="col">{formats[format]}</th>
                      {columns.map((key) => (
                        <th scope="col">
                          <a
                            class="settings-stats-link"
                            href={href({ format: key })}
                          >
                            {formats[key]}
                          </a>
                        </th>
                      ))}
                    </>
                  ) : (
                    <>
                      <th>{posts}</th>
                      <th>{words}</th>
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr>
                    <th scope="row">
                      {yearly ? (
                        <a
                          class="settings-stats-link"
                          href={href({ period: "month", year: row.start })}
                        >
                          {row.start} →
                        </a>
                      ) : (
                        dateLabel(row.start, row.end)
                      )}
                    </th>
                    {compare ? (
                      <>
                        {[row, ...columns.map((key) => row.formats[key])].map(
                          (counts) => (
                            <td>
                              <span
                                class="publishing-posts"
                                aria-label={posts + " " + number(counts.posts)}
                              >
                                {number(counts.posts)}
                              </span>
                              <span
                                class="publishing-words"
                                aria-label={words + " " + number(counts.words)}
                              >
                                {number(counts.words)}
                              </span>
                            </td>
                          ),
                        )}
                      </>
                    ) : (
                      <>
                        <td style={`--share:${(100 * row.posts) / maxPosts}%`}>
                          {number(row.posts)}
                        </td>
                        <td style={`--share:${(100 * row.words) / maxWords}%`}>
                          {number(row.words)}
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p class="text-sm text-muted-foreground">
        {i18n._(
          msg({
            message:
              "Includes replies and private posts. Words include titles, body text and quotes.",
            comment: "@context: Publishing stats counting rules",
          }),
        )}
      </p>
    </div>
  );
}
