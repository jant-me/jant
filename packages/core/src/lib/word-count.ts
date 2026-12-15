/**
 * Word counts for Publishing stats.
 *
 * A post's words are the text it publishes: a Note's or Link's title and
 * body, a Quote's quoted text and body. A Quote's `title` holds the quoted
 * author and its `url` the source, so neither counts; nor does any URL or
 * link destination. Han, Hiragana, and Katakana characters count one each,
 * the way Chinese and Japanese writers count; every other run of letters,
 * marks, and digits counts as one word, apostrophes and hyphens inside it
 * included.
 */

import type { Format } from "../types.js";
import { extractBodyText } from "./summary.js";

const CJK = String.raw`\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}`;
const LETTER = String.raw`(?:(?![${CJK}])[\p{L}\p{M}\p{N}])`;
// A word may hold an apostrophe or hyphen between letters: "don't", "well-known".
const WORD = new RegExp(`[${CJK}]|${LETTER}+(?:['’-]${LETTER}+)*`, "gu");

/**
 * Count the words in plain text.
 *
 * @param text - Plain text, already free of markup
 * @returns The number of words, counting each CJK character as one
 * @example
 * countWords("Hello 世界"); // 3
 * countWords("don't stop"); // 2
 */
export function countWords(text: string): number {
  return text.match(WORD)?.length ?? 0;
}

/** The fields of a post that hold its text. */
export interface PostTextFields {
  format: Format;
  title: string | null;
  /** TipTap JSON, as stored in `post.body`. */
  body: string | null;
  quoteText: string | null;
}

/**
 * Count the words a post publishes.
 *
 * @param post - The post's format and text fields
 * @returns Words in the title and body, or in the quote and body for a Quote
 * @example
 * countPostWords({ format: "quote", title: "Laozi", body: null, quoteText: "上善若水" }); // 4
 */
export function countPostWords(post: PostTextFields): number {
  const lead = post.format === "quote" ? post.quoteText : post.title;
  const body = post.body ? extractBodyText(post.body) : null;
  return countWords([lead, body].filter(Boolean).join(" "));
}
