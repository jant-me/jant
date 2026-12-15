import { msg } from "@lingui/core/macro";
import type { I18n } from "../../../i18n/i18n.js";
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
    formats,
  };
}
