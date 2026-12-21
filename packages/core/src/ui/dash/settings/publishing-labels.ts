import { msg } from "@lingui/core/macro";
import type { I18n } from "../../../i18n/i18n.js";
import type { WritingRhythmSummary } from "../../../lib/publishing-share-card.js";
import type { PublishingFormat } from "../../../services/publishing.js";

type Translator = Pick<I18n, "_">;

/**
 * Names of the publishing stats page, shared by the page and its share card.
 *
 * @param i18n - Translator in the author's language
 * @returns The page title, the three totals, and the four format rows
 * @example getPublishingLabels(i18n).formats.titled // "Titled notes"
 */
export function getPublishingLabels(i18n: Translator) {
  const formats: Record<PublishingFormat, string> = {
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
  return {
    title: i18n._(
      msg({
        message: "Publishing stats",
        comment: "@context: Publishing stats page title",
      }),
    ),
    posts: i18n._(
      msg({
        message: "Posts",
        comment: "@context: Number of published posts",
      }),
    ),
    words: i18n._(
      msg({
        message: "Words",
        comment: "@context: Word count for published posts",
      }),
    ),
    activeDays: i18n._(
      msg({
        message: "Days published",
        comment: "@context: Number of days with published posts",
      }),
    ),
    byFormat: i18n._(
      msg({
        message: "By format",
        comment: "@context: Publishing stats table of counts per post format",
      }),
    ),
    byMonth: i18n._(
      msg({
        message: "By month",
        comment: "@context: Publishing stats table of counts per month",
      }),
    ),
    byYear: i18n._(
      msg({
        message: "By year",
        comment: "@context: Publishing stats table of counts per year",
      }),
    ),
    all: i18n._(
      msg({
        message: "All",
        context: "publishing-period",
        comment:
          "@context: Option beside the year switcher on Publishing stats to show all-time totals",
      }),
    ),
    calendar: i18n._(
      msg({
        message: "Calendar",
        comment:
          "@context: Section heading above the year activity calendar on the publishing stats page and share card",
      }),
    ),
    longestStreak: i18n._(
      msg({
        message: "Longest streak",
        comment:
          "@context: Highlight label for the longest run of consecutive publishing days",
      }),
    ),
    busiestMonth: i18n._(
      msg({
        message: "Busiest month",
        comment:
          "@context: Highlight label for the month with the most published posts",
      }),
    ),
    busiestYear: i18n._(
      msg({
        message: "Busiest year",
        comment:
          "@context: Highlight label for the year with the most published posts in the all-time view",
      }),
    ),
    busiestDay: i18n._(
      msg({
        message: "Busiest day",
        comment:
          "@context: Highlight label for the single day with the most published posts",
      }),
    ),
    avgPerPost: i18n._(
      msg({
        message: "Average per post",
        comment:
          "@context: Highlight label for the mean word count per published post",
      }),
    ),
    formatDays: (count: number) =>
      i18n._(
        msg({
          message: "{count, plural, one {# day} other {# days}}",
          comment:
            "@context: Length of a consecutive publishing streak in days",
        }),
        { count },
      ),
    formatPosts: (count: number) =>
      i18n._(
        msg({
          message: "{count, plural, one {# post} other {# posts}}",
          comment:
            "@context: Short post count paired with a peak period or day",
        }),
        { count },
      ),
    formatWords: (count: number) =>
      i18n._(
        msg({
          message: "{count, plural, one {# word} other {# words}}",
          comment: "@context: Mean word count per post",
        }),
        { count },
      ),
    writingRhythm: i18n._(
      msg({
        message: "Writing rhythm",
        comment:
          "@context: Section heading above the 24-hour publishing distribution chart",
      }),
    ),
    formatRhythmSummary: (summary: WritingRhythmSummary) => {
      switch (summary.window) {
        case "morning":
          return i18n._(
            msg({
              message: "Morning writer · {percent}% before noon",
              comment:
                "@context: Summary label for a blogger who publishes mostly between 06:00 and 11:59",
            }),
            { percent: summary.percent },
          );
        case "afternoon":
          return i18n._(
            msg({
              message: "Afternoon writer · {percent}% from 12–6 PM",
              comment:
                "@context: Summary label for a blogger who publishes mostly between 12:00 and 17:59",
            }),
            { percent: summary.percent },
          );
        case "evening":
          return i18n._(
            msg({
              message: "Evening writer · {percent}% from 6–10 PM",
              comment:
                "@context: Summary label for a blogger who publishes mostly between 18:00 and 21:59",
            }),
            { percent: summary.percent },
          );
        case "late_night":
          return i18n._(
            msg({
              message: "Late-night writer · {percent}% after 10 PM",
              comment:
                "@context: Summary label for a blogger who publishes mostly between 22:00 and 05:59",
            }),
            { percent: summary.percent },
          );
      }
    },
    formatHourPosts: (hour: number, count: number) =>
      i18n._(
        msg({
          message: "{hour}: {count, plural, one {# post} other {# posts}}",
          comment:
            "@context: Tooltip for one hour bar on the 24-hour writing rhythm chart; {hour} is a 24-hour clock label like 22:00",
        }),
        { hour: `${String(hour).padStart(2, "0")}:00`, count },
      ),
    formatDaySummary: (date: string, posts: number, words: number) =>
      i18n._(
        msg({
          message:
            "{date}: {posts, plural, one {# post} other {# posts}}, {words, plural, one {# word} other {# words}}",
          comment:
            "@context: Tooltip on one day of the publishing calendar, or on one week of the all-time calendar; {date} is a date like Mar 14, or a date range like Sep 22 – 28, 2025",
        }),
        { date, posts, words },
      ),
    formatMonthSummary: (month: string, posts: number, words: number) =>
      i18n._(
        msg({
          message:
            "{month}: {posts, plural, one {# post} other {# posts}}, {words, plural, one {# word} other {# words}}",
          comment:
            "@context: Hover readout for one month on the monthly publishing chart; {month} is a short month name like Apr",
        }),
        { month, posts, words },
      ),
    topCollections: i18n._(
      msg({
        message: "Top collections",
        comment:
          "@context: Heading for the ranked list of collections with the most published posts",
      }),
    ),
    topDomains: i18n._(
      msg({
        message: "Top shared sites",
        comment:
          "@context: Heading for the ranked list of link hostnames shared most often",
      }),
    ),
    topQuoteAuthors: i18n._(
      msg({
        message: "Most quoted",
        comment:
          "@context: Heading for the ranked list of people, books, or sources quoted most often",
      }),
    ),
    formats,
  };
}
