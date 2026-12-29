/**
 * Summary Extraction from Tiptap JSON
 *
 * Extracts plain-text and HTML summaries from a Tiptap JSON document
 * for use in feeds, meta descriptions, and article previews.
 */

import type { JSONContent } from "@tiptap/core";
import {
  getCalloutName,
  isCollapsedByDefault,
  isDetailsOrCallout,
  splitTitledBlock,
} from "./details-callout.js";
import { normalizeFootnoteArtifacts } from "./footnotes.js";
import {
  renderTiptapDocument,
  type TiptapRenderOptions,
} from "./tiptap-render.js";

interface TiptapNode {
  type: string;
  content?: TiptapNode[];
  text?: string;
  marks?: Array<{
    type: string;
    attrs?: Record<string, unknown>;
  }>;
  attrs?: Record<string, unknown>;
}

/**
 * Summary limits for titled, article-style posts — the excerpt is a teaser
 * and the reader continues on the post's own page.
 */
export const ARTICLE_SUMMARY_MAX_BLOCKS = 5;
export const ARTICLE_SUMMARY_MAX_CHARS = 500;
/**
 * Larger limits for untitled notes — the body itself is the content, so the
 * preview only exists to cap runaway length.
 */
export const NOTE_SUMMARY_MAX_BLOCKS = 10;
export const NOTE_SUMMARY_MAX_CHARS = 1500;
/** Don't truncate an untitled note just to hide a tail under this many chars. */
export const NOTE_SUMMARY_MIN_HIDDEN_CHARS = 200;

/**
 * Compound block containers whose children are walked individually so a single
 * long list or multi-paragraph quote can be cut at an inner block boundary
 * instead of behaving as one indivisible unit.
 */
const SUMMARY_CONTAINER_TYPES = new Set([
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
]);

/**
 * Leaf block node types that carry user-visible content for summary extraction.
 * Horizontal rules and images never count toward a summary's limits: HTML
 * summaries preserve horizontal rules inside the kept range (pulling any rule
 * that sits right at a truncation fold into the hidden tail) and can opt in to
 * images (see `SummaryOptions`).
 *
 * A collapsible section or callout is one leaf: cut in half, a section would
 * open onto part of its content. A collapsed one counts only its title, which
 * is all the room it takes (see `extractPlainText`).
 */
const SUMMARY_LEAF_TYPES = new Set([
  "paragraph",
  "heading",
  "codeBlock",
  "table",
  "details",
  "callout",
]);

interface SummaryLeaf {
  path: number[];
  node: TiptapNode;
  text: string;
  width: number;
  isHeading: boolean;
}

function collectSummaryWalk(nodes: TiptapNode[]): {
  leaves: SummaryLeaf[];
  rules: number[][];
  moreBreakPath: number[] | null;
} {
  const leaves: SummaryLeaf[] = [];
  const rules: number[][] = [];
  let moreBreakPath: number[] | null = null;

  const visit = (list: TiptapNode[], prefix: number[]): void => {
    for (let i = 0; i < list.length; i++) {
      const node = list[i];
      if (!node) continue;
      const path = [...prefix, i];
      if (node.type === "moreBreak") {
        if (!moreBreakPath) moreBreakPath = path;
        return;
      }
      if (node.type === "horizontalRule") {
        rules.push(path);
        continue;
      }
      if (SUMMARY_LEAF_TYPES.has(node.type)) {
        const text = extractPlainText(node).trim();
        leaves.push({
          path,
          node,
          text,
          width: textWidth(text),
          isHeading: node.type === "heading",
        });
        continue;
      }
      if (SUMMARY_CONTAINER_TYPES.has(node.type) && node.content) {
        visit(node.content, path);
        if (moreBreakPath) return;
      }
    }
  };

  visit(nodes, []);
  return { leaves, rules, moreBreakPath };
}

function comparePaths(a: readonly number[], b: readonly number[]): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const left = a[i] ?? 0;
    const right = b[i] ?? 0;
    if (left !== right) return left - right;
  }
  return a.length - b.length;
}

function hasPathPrefix(
  path: readonly number[],
  prefix: readonly number[],
): boolean {
  if (path.length < prefix.length) return false;
  for (let i = 0; i < prefix.length; i++) {
    if (path[i] !== prefix[i]) return false;
  }
  return true;
}

/**
 * Lift a cut path out of any ancestor container that holds no selected content
 * before the cut, so neither segment ends up with an empty `<ul>`, `<ol>`,
 * `<li>`, or `<blockquote>`.
 */
function liftBreakPath(
  rawPath: readonly number[],
  selectedPaths: readonly (readonly number[])[],
): number[] {
  const path = [...rawPath];
  while (path.length > 1) {
    const parentPrefix = path.slice(0, -1);
    const parentHasSelected = selectedPaths.some((sel) =>
      hasPathPrefix(sel, parentPrefix),
    );
    if (parentHasSelected) break;
    path.pop();
  }
  return path;
}

function pruneNodeToSelected(
  node: TiptapNode,
  path: readonly number[],
  selectedKeys: ReadonlySet<string>,
  selectedPaths: readonly (readonly number[])[],
): TiptapNode | null {
  const key = path.join(".");
  if (selectedKeys.has(key)) return node;
  if (!SUMMARY_CONTAINER_TYPES.has(node.type) || !node.content) return null;
  const hasDescendant = selectedPaths.some(
    (sel) => sel.length > path.length && hasPathPrefix(sel, path),
  );
  if (!hasDescendant) return null;
  const content: TiptapNode[] = [];
  for (let i = 0; i < node.content.length; i++) {
    const child = node.content[i];
    if (!child) continue;
    const kept = pruneNodeToSelected(
      child,
      [...path, i],
      selectedKeys,
      selectedPaths,
    );
    if (kept) content.push(kept);
  }
  return content.length > 0 ? { ...node, content } : null;
}

/**
 * How much room a run of text takes on the page, in Latin characters.
 *
 * A Han, kana or hangul character is a full em wide where a Latin letter is
 * about half of one, so a 500-character Chinese teaser stands twice as tall as
 * a 500-character English one. Each East Asian wide or fullwidth character
 * counts as two, which keeps the character budgets below meaning the same
 * amount of screen in either script.
 *
 * @param text - Plain text
 * @returns Its length with wide characters counted twice
 *
 * @example
 * ```ts
 * textWidth("hello"); // 5
 * textWidth("你好"); // 4
 * ```
 */
export function textWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    width += WIDE_CHAR.test(char) ? 2 : 1;
  }
  return width;
}

/** Han, kana, hangul, CJK punctuation and fullwidth forms: one em wide. */
const WIDE_CHAR =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\u3000-\u303F\uFF00-\uFF60\uFFE0-\uFFE6]/u;

/**
 * Display-width threshold separating pull-quote epigrams from passage excerpts.
 *
 * 110 weighted columns is ~55 CJK characters or ~110 Latin characters (~3 lines
 * on a phone). Beyond that — or when the quote has multiple paragraphs — the
 * card steps down from pull-quote sizing to a calmer book-passage scale.
 */
export const LONG_QUOTE_TEXT_WIDTH = 110;

export type QuoteLength = "short" | "long";

/**
 * Classify a Quote post's body as a short epigram or a longer passage so CSS
 * can scale typography without turning multi-sentence excerpts into oversized
 * display blocks.
 *
 * @param text - Plain-text quote body
 * @returns `"long"` for multi-paragraph quotes or text wider than
 *   `LONG_QUOTE_TEXT_WIDTH`, otherwise `"short"`
 * @example
 * ```ts
 * getQuoteLength("While we wait for life, life passes."); // "short"
 * getQuoteLength("A\n\nB"); // "long"
 * ```
 */
export function getQuoteLength(text: string): QuoteLength {
  const trimmed = text.trim();
  if (!trimmed) return "short";
  if (/\r?\n[ \t]*\r?\n/.test(trimmed)) return "long";
  return textWidth(trimmed) > LONG_QUOTE_TEXT_WIDTH ? "long" : "short";
}

/**
 * Recursively extracts plain text from a Tiptap node, ignoring marks.
 *
 * Content behind a collapsed title is left out. The author hid it until the
 * reader opens it, and a spoiler or an answer would otherwise show up in link
 * previews and list excerpts.
 */
function extractPlainText(node: TiptapNode): string {
  if (node.type === "text") return node.text ?? "";
  if (node.type === "hardBreak") return "\n";
  if (isDetailsOrCallout(node)) {
    const { title, body } = splitTitledBlock(node);
    const titleText = title ? extractPlainText(title).trim() : "";
    const named =
      titleText ||
      (node.type === "callout" ? getCalloutName(node.attrs?.kind) : "");
    const visible = isCollapsedByDefault(node) ? [] : body;
    return [named, ...visible.map(extractPlainText)]
      .filter((text) => text.trim())
      .join("\n");
  }
  if (!node.content) return "";
  return node.content.map(extractPlainText).join("");
}

/**
 * Extracts a plain-text summary from a Tiptap JSON body string.
 *
 * Algorithm:
 * 1. If a `moreBreak` node is found, collect all paragraph text before it
 * 2. Otherwise, accumulate paragraph nodes until limits are reached
 * 3. Skip headings, images, code blocks, blockquotes, lists, horizontal rules
 *
 * @param bodyJson - Tiptap JSON string
 * @param maxParagraphs - Maximum number of paragraphs to include
 * @param maxChars - Maximum total character count
 * @returns Plain text summary, or null if no paragraphs found
 *
 * @example
 * ```ts
 * const summary = extractSummary(body, 5, 500);
 * ```
 */
/**
 * Content-bearing TipTap node types whose text should be indexed for search.
 * Block-level containers (bulletList, orderedList, table, etc.) are included
 * because they recurse into child nodes that carry text.
 */
const SEARCHABLE_TYPES = new Set([
  "doc",
  "paragraph",
  "heading",
  "codeBlock",
  "bulletList",
  "orderedList",
  "listItem",
  "blockquote",
  "table",
  "tableRow",
  "tableCell",
  "tableHeader",
  "details",
  "detailsSummary",
  "callout",
  "calloutTitle",
  "footnoteDefinition",
  "text",
  "hardBreak",
]);

/**
 * Recursively extracts all searchable plain text from a TipTap JSON body string.
 *
 * Used for FTS indexing — includes text from paragraphs, headings, code blocks,
 * lists, blockquotes, callouts, collapsible sections (open or not), and tables.
 * Skips non-textual nodes (image, moreBreak, horizontalRule). Block-level nodes
 * are joined with spaces for better trigram matching.
 *
 * @param bodyJson - TipTap JSON string (the `body` column)
 * @param options.includeLinkHrefs
 *   When `true`, URLs from inline link marks are appended after the link text
 *   so they get indexed for search. Default `false` keeps the output clean for
 *   plain-text consumers like `toPlainText`/`extractTitle`.
 * @returns Plain text for FTS indexing, or null if parsing fails or doc is empty
 *
 * @example
 * ```ts
 * const text = extractBodyText(body);
 * // "Hello world Some code here"
 *
 * const indexed = extractBodyText(body, { includeLinkHrefs: true });
 * // "See this page https://example.com"
 * ```
 */
export function extractBodyText(
  bodyJson: string,
  options: { includeLinkHrefs?: boolean } = {},
): string | null {
  let doc: TiptapNode;
  try {
    doc = JSON.parse(bodyJson) as TiptapNode;
  } catch {
    return null;
  }

  if (doc.type !== "doc" || !doc.content) return null;

  const includeLinkHrefs = options.includeLinkHrefs === true;

  function collectText(node: TiptapNode): string {
    if (!SEARCHABLE_TYPES.has(node.type)) return "";
    if (node.type === "text") {
      const text = node.text ?? "";
      if (!includeLinkHrefs || !node.marks || node.marks.length === 0) {
        return text;
      }
      const hrefs: string[] = [];
      for (const mark of node.marks) {
        if (mark.type !== "link") continue;
        const href = mark.attrs?.href;
        if (typeof href === "string" && href.trim()) hrefs.push(href);
      }
      return hrefs.length > 0 ? `${text} ${hrefs.join(" ")}` : text;
    }
    if (node.type === "hardBreak") return " ";
    if (!node.content) return "";
    return node.content.map(collectText).join(" ");
  }

  const parts: string[] = [];
  for (const child of doc.content) {
    const text = collectText(child).trim();
    if (text) parts.push(text);
  }

  return parts.length > 0 ? parts.join(" ") : null;
}

export function extractSummary(
  bodyJson: string,
  maxBlocks: number,
  maxChars: number,
): string | null {
  let doc: TiptapNode;
  try {
    doc = JSON.parse(bodyJson) as TiptapNode;
  } catch {
    return null;
  }

  if (doc.type !== "doc" || !doc.content) return null;

  const { leaves, moreBreakPath } = collectSummaryWalk(doc.content);
  if (moreBreakPath) {
    const blocks = leaves
      .map((leaf) => leaf.text)
      .filter((text) => text.length > 0);
    return blocks.length > 0 ? blocks.join("\n\n") : null;
  }

  const blocks: string[] = [];
  let totalChars = 0;

  for (const leaf of leaves) {
    if (!leaf.text) continue;

    if (
      (blocks.length >= maxBlocks ||
        totalChars + leaf.text.length > maxChars) &&
      blocks.length > 0
    ) {
      break;
    }

    blocks.push(leaf.text);
    totalChars += leaf.text.length;
  }

  return blocks.length > 0 ? blocks.join("\n\n") : null;
}

/**
 * What an HTML summary keeps beyond the block and character limits.
 */
export interface SummaryOptions {
  /**
   * Keep images in the excerpt, each in its place. Before a `moreBreak`
   * marker every image is kept, since the author chose that range. Otherwise
   * the first image ahead of the cut is kept — one that sits after the last
   * kept block but before the next dropped one counts as ahead of it — and
   * the rest are left for the full page. Images never count toward the block
   * or character limit, so keeping one never pushes text out. Default
   * `false`: the excerpt omits images.
   */
  includeImages?: boolean;
  /**
   * Stop ahead of the first heading once the summary holds a text block, so
   * the summary is the post's lead: a heading opens the body proper, and a
   * teaser that ran past one showed a section title with its first paragraph
   * and nothing of the section. Headings the post opens with are kept, so a
   * post that starts with one still has a summary. This cut is structural,
   * never softened by `minHiddenChars`. Default `false`: headings are blocks
   * like any other, which is what a note wants — its body is the content and
   * the limits only cap runaway length.
   */
  stopAtHeading?: boolean;
}

/**
 * Extracts an HTML summary from a Tiptap JSON body by taking the first
 * N content-bearing block nodes and rendering them as HTML.
 *
 * Unlike the plain-text `extractSummary`, this preserves the original
 * structure (lists, blockquotes, headings, etc.) for rich previews.
 *
 * Character limits count East Asian wide characters as two
 * ({@link textWidth}), so a Chinese teaser takes the room an English one
 * does. With `stopAtHeading`, the summary is the post's lead and ends ahead
 * of its first heading; see {@link SummaryOptions}.
 *
 * @param bodyJson - Tiptap JSON string
 * @param maxBlocks - Maximum number of top-level blocks to include
 * @param maxChars - Maximum total plain-text width, in Latin characters
 * @param minHiddenChars - Tolerance for limit-based truncation: when > 0 and a
 *   block/char limit would hide a tail shorter than this many plain-text
 *   characters, the truncation is cancelled — all remaining content blocks are
 *   included and `hasMore` is `false`. Avoids a "read more" that reveals only a
 *   sliver of text. Explicit `moreBreak` markers reflect author intent and are
 *   never subject to this tolerance.
 * @param renderOptions - Renderer options such as the post footnote namespace
 * @param options - Whether the excerpt keeps images and whether it stops at
 *   a heading; see {@link SummaryOptions}
 * @returns HTML summary, whether content was truncated, and the index in
 *   `doc.content` where the content after the summary boundary begins, or null.
 *   `breakAtIndex` lets callers align the summary with the full-body rendering
 *   when splitting at the "read more" boundary (e.g. to insert an anchor).
 *   With images kept, `hasMore` is also true when an image was left out.
 *
 * @example
 * ```ts
 * const result = extractSummaryHtml(body, 5, 500);
 * // { html: "<ul><li><p>Item</p></li></ul>", hasMore: true, breakAtIndex: 1 }
 *
 * extractSummaryHtml(body, 5, 500, 0, {}, { includeImages: true });
 * // { html: "<figure><img src=\"…\"></figure><p>Intro</p>", hasMore: true, breakAtIndex: 2 }
 * ```
 */
export interface HtmlSummaryResult {
  html: string;
  hasMore: boolean;
  breakAtIndex: number;
  /**
   * Present when the cut lands inside a compound block (`bulletList`,
   * `orderedList`, `listItem`, or `blockquote`) rather than between top-level
   * `doc.content` nodes.
   */
  breakPath?: number[];
}

export function extractSummaryHtml(
  bodyJson: string,
  maxBlocks: number = 5,
  maxChars: number = 500,
  minHiddenChars: number = 0,
  renderOptions: TiptapRenderOptions = {},
  options: SummaryOptions = {},
): HtmlSummaryResult | null {
  let parsed: TiptapNode;
  try {
    parsed = JSON.parse(bodyJson) as TiptapNode;
  } catch {
    return null;
  }

  if (parsed.type !== "doc" || !parsed.content) return null;

  const doc = normalizeFootnoteArtifacts(parsed as JSONContent) as TiptapNode;
  const nodes = doc.content ?? [];
  const includeImages = options.includeImages === true;
  const stopAtHeading = options.stopAtHeading === true;
  const renderSelected = (
    selectedPaths: readonly (readonly number[])[],
  ): string => {
    const selectedKeys = new Set(selectedPaths.map((p) => p.join(".")));
    const keptTop: TiptapNode[] = [];
    for (let i = 0; i < nodes.length; i++) {
      const node = nodes[i];
      if (!node) continue;
      const kept = pruneNodeToSelected(node, [i], selectedKeys, selectedPaths);
      if (kept) keptTop.push(kept);
    }
    const subDoc: JSONContent = {
      type: "doc",
      content: [
        ...keptTop,
        ...nodes.filter((node) => node.type === "footnoteDefinition"),
      ] as JSONContent[],
    };
    return renderTiptapDocument(subDoc, renderOptions);
  };

  const { leaves, rules, moreBreakPath } = collectSummaryWalk(nodes);

  // Check for moreBreak — take all content leaves (and, if requested, top-level
  // images) ahead of it, plus any horizontal rules in that range once there is
  // real content to accompany them.
  if (moreBreakPath) {
    const selectedPaths: number[][] = leaves.map((leaf) => leaf.path);
    const moreTopIdx = moreBreakPath[0] ?? 0;
    if (includeImages) {
      for (let i = 0; i < moreTopIdx; i++) {
        if (nodes[i]?.type === "image") {
          selectedPaths.push([i]);
        }
      }
    }
    if (selectedPaths.length === 0) return null;
    selectedPaths.push(...rules);
    const breakPath = liftBreakPath(moreBreakPath, selectedPaths);
    return {
      html: renderSelected(selectedPaths),
      hasMore: true,
      breakAtIndex: breakPath[0] ?? 0,
      ...(breakPath.length > 1 ? { breakPath } : {}),
    };
  }

  let totalContentChars = 0;
  for (const leaf of leaves) {
    totalContentChars += leaf.width;
  }

  const selectedLeafIndices: number[] = [];
  let totalChars = 0;
  let hasTextBlock = false;
  let cutAtHeading = false;
  let firstExcludedLeafIdx = leaves.length;

  for (let idx = 0; idx < leaves.length; idx++) {
    const leaf = leaves[idx]!;
    if (selectedLeafIndices.length > 0) {
      if (stopAtHeading && leaf.isHeading && hasTextBlock) {
        firstExcludedLeafIdx = idx;
        cutAtHeading = true;
        break;
      }
      if (
        selectedLeafIndices.length >= maxBlocks ||
        totalChars + leaf.width > maxChars
      ) {
        firstExcludedLeafIdx = idx;
        break;
      }
    }

    selectedLeafIndices.push(idx);
    totalChars += leaf.width;
    if (!leaf.isHeading) hasTextBlock = true;
  }

  let hasMore = selectedLeafIndices.length < leaves.length;

  // Tolerance: don't truncate just to hide a tiny tail. When a block/char limit
  // triggered the cut and the hidden content is shorter than `minHiddenChars`,
  // include the remaining content blocks instead. `moreBreak` is handled above
  // and never reaches this path; a heading cut is structural and stands.
  if (
    hasMore &&
    !cutAtHeading &&
    minHiddenChars > 0 &&
    totalContentChars - totalChars < minHiddenChars
  ) {
    for (let idx = firstExcludedLeafIdx; idx < leaves.length; idx++) {
      selectedLeafIndices.push(idx);
    }
    firstExcludedLeafIdx = leaves.length;
    hasMore = false;
  }

  // Don't leave an authored blank line (`<p></p>`) dangling right above the
  // fold; pull the cut ahead of trailing empty paragraphs so the blank line
  // reveals together with the section it introduces.
  while (
    hasMore &&
    selectedLeafIndices.length > 1 &&
    leaves[selectedLeafIndices[selectedLeafIndices.length - 1]!]!.width === 0 &&
    !leaves[selectedLeafIndices[selectedLeafIndices.length - 1]!]!.node.content
      ?.length
  ) {
    firstExcludedLeafIdx = selectedLeafIndices.pop()!;
  }

  const contentPaths: number[][] = selectedLeafIndices.map(
    (idx) => leaves[idx]!.path,
  );
  const lastLeafPath = contentPaths.at(-1) ?? null;
  const lastLeafTopIdx = lastLeafPath ? (lastLeafPath[0] ?? -1) : -1;

  // Like trailing empty paragraphs above, don't leave a horizontal rule
  // dangling right above a truncation fold: pull the boundary ahead of any
  // rule sitting between the last kept leaf and the first excluded leaf so
  // the divider reveals together with the hidden section.
  let rawBreakPath: number[] | null = null;
  const excludedLeaf = leaves[firstExcludedLeafIdx];
  if (excludedLeaf) {
    const excludedLeafPath = excludedLeaf.path;
    const firstTrailingRule = lastLeafPath
      ? rules.find(
          (rule) =>
            comparePaths(rule, lastLeafPath) > 0 &&
            comparePaths(rule, excludedLeafPath) < 0,
        )
      : undefined;
    rawBreakPath = firstTrailingRule ?? excludedLeafPath;
  }

  let breakPath = rawBreakPath
    ? liftBreakPath(rawBreakPath, contentPaths)
    : [lastLeafTopIdx + 1];
  const cutTopIdx = rawBreakPath ? (breakPath[0] ?? 0) : nodes.length;

  if (includeImages) {
    const imageIdx = nodes.findIndex(
      (node, i) => i < cutTopIdx && node.type === "image",
    );
    if (imageIdx !== -1) {
      contentPaths.push([imageIdx]);
      if (breakPath.length === 1 && imageIdx + 1 > (breakPath[0] ?? 0)) {
        breakPath = [imageIdx + 1];
      }
    }
    if (nodes.some((node, i) => node.type === "image" && i !== imageIdx)) {
      hasMore = true;
    }
  }

  if (contentPaths.length === 0) return null;

  const lastContentPath = contentPaths.reduce((latest, path) =>
    comparePaths(path, latest) > 0 ? path : latest,
  );
  const keptRules = hasMore
    ? rules.filter((rule) => comparePaths(rule, lastContentPath) < 0)
    : rules;
  const selectedPaths = [...contentPaths, ...keptRules];
  if (!hasMore && breakPath.length === 1) {
    const lastTopIdx = selectedPaths.reduce(
      (last, path) => Math.max(last, path[0] ?? -1),
      -1,
    );
    breakPath = [lastTopIdx + 1];
  }

  return {
    html: renderSelected(selectedPaths),
    hasMore,
    breakAtIndex: breakPath[0] ?? 0,
    ...(breakPath.length > 1 ? { breakPath } : {}),
  };
}

/**
 * Extract the summary the site's timeline shows for a post, at the boundary
 * the timeline uses.
 *
 * Wraps {@link extractSummaryHtml} with the limits that decide where a card
 * stops: a titled note is an article whose excerpt is its lead, cut ahead of
 * the first heading; an untitled note or a link's commentary is timeline prose
 * that only needs a length cap. Callers that need that boundary — the feed
 * renderer, the theme exporter — share this rather than repeating five numbers
 * each.
 *
 * @param bodyJson - TipTap JSON body, or null/undefined for a post without one
 * @param isArticle - Whether the post is a titled article (`format === "note" && !!title`)
 * @param renderOptions - Renderer options, notably the footnote namespace
 * @returns The truncated HTML and whether content continues, or null when
 *   there is no TipTap document to truncate
 * @example
 * extractTimelineSummary(post.body, post.format === "note" && !!post.title, { namespace: post.id });
 * // { html: "<p>Intro</p>", hasMore: true }
 */
export function extractTimelineSummary(
  bodyJson: string | null | undefined,
  isArticle: boolean,
  renderOptions: TiptapRenderOptions = {},
): { html: string; hasMore: boolean } | null {
  if (!bodyJson) return null;
  const result = extractSummaryHtml(
    bodyJson,
    isArticle ? ARTICLE_SUMMARY_MAX_BLOCKS : NOTE_SUMMARY_MAX_BLOCKS,
    isArticle ? ARTICLE_SUMMARY_MAX_CHARS : NOTE_SUMMARY_MAX_CHARS,
    isArticle ? 0 : NOTE_SUMMARY_MIN_HIDDEN_CHARS,
    renderOptions,
    { stopAtHeading: isArticle },
  );
  return result ? { html: result.html, hasMore: result.hasMore } : null;
}
