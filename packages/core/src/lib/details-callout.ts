/**
 * Collapsible sections (`<details>`) and callouts (`> [!NOTE]`).
 *
 * Both are the same shape: a one-line title followed by blocks. This module
 * owns their Markdown grammar and schema nodes; `tiptap-render.ts` publishes
 * them, `summary.ts` indexes and excerpts them, and the editor adds its
 * controls on top (`client/tiptap/details-callout-node.ts`).
 *
 * The grammar and what it deliberately leaves as text are specified in
 * `docs/internal/markdown-contract.md`.
 */

import {
  mergeAttributes,
  Node,
  type JSONContent,
  type MarkdownParseHelpers,
  type MarkdownRendererHelpers,
  type MarkdownToken,
} from "@tiptap/core";
import { escapeHtml } from "./html.js";
import { sanitizeRichTextHref } from "./url.js";

/** The callout kinds Jant recognizes, in the order the editor lists them. */
export const CALLOUT_KINDS = [
  "note",
  "tip",
  "important",
  "warning",
  "caution",
] as const;

export type CalloutKind = (typeof CALLOUT_KINDS)[number];

/** Whether a callout can be collapsed, and how it starts: `+` or `-`. */
export type CalloutFold = "open" | "closed";

/** Localized text of the editor's controls for both blocks. */
export interface DetailsCalloutLabels {
  /** Shown in the title of a section that has none. */
  summaryPlaceholder: string;
  /** Accessible name of the open or collapsed picker. */
  stateLabel: string;
  open: string;
  collapsed: string;
  /** Accessible name of the callout kind picker. */
  kindLabel: string;
}

export const DEFAULT_DETAILS_CALLOUT_LABELS: DetailsCalloutLabels = {
  summaryPlaceholder: "Title",
  stateLabel: "Starts as",
  open: "Starts open",
  collapsed: "Starts collapsed",
  kindLabel: "Callout type",
};

const CALLOUT_NAMES: Record<CalloutKind, string> = {
  note: "Note",
  tip: "Tip",
  important: "Important",
  warning: "Warning",
  caution: "Caution",
};

/**
 * Resolve a callout's `kind` attribute, stored as the author typed it.
 *
 * @param value - The attribute, in any letter case
 * @returns The canonical kind; `note` when the value is none of the five
 * @example
 * getCalloutKind("WARNING"); // "warning"
 */
export function getCalloutKind(value: unknown): CalloutKind {
  const kind = typeof value === "string" ? value.toLowerCase() : "";
  return CALLOUT_KINDS.find((candidate) => candidate === kind) ?? "note";
}

/**
 * The title a callout shows when its author gave it none.
 *
 * It repeats the word written in the Markdown, as GitHub and Obsidian do, so
 * it is the same in every language.
 *
 * @param value - The callout's `kind` attribute
 * @returns The kind's name
 * @example
 * getCalloutName("tip"); // "Tip"
 */
export function getCalloutName(value: unknown): string {
  return CALLOUT_NAMES[getCalloutKind(value)];
}

/**
 * Read a callout's `fold` attribute.
 *
 * @param value - The stored attribute
 * @returns `open` or `closed` for a collapsible callout, otherwise null
 * @example
 * getCalloutFold("closed"); // "closed"
 */
export function getCalloutFold(value: unknown): CalloutFold | null {
  return value === "open" || value === "closed" ? value : null;
}

/** Whether a node is a collapsible section or a callout. */
export function isDetailsOrCallout(node: { type?: string }): boolean {
  return node.type === "details" || node.type === "callout";
}

/**
 * Whether a reader sees only the node's title until they open it.
 *
 * @param node - Any TipTap node
 * @returns True for a section or callout that starts collapsed
 * @example
 * isCollapsedByDefault({ type: "details", attrs: { open: false } }); // true
 */
export function isCollapsedByDefault(node: {
  type?: string;
  attrs?: Record<string, unknown>;
}): boolean {
  if (node.type === "details") return node.attrs?.open !== true;
  return (
    node.type === "callout" && getCalloutFold(node.attrs?.fold) === "closed"
  );
}

/**
 * Split a section or callout into its title and body.
 *
 * A body holding nothing but one empty paragraph is what the schema requires
 * of a node that has a title only, so it comes back empty.
 *
 * @param node - A `details` or `callout` node
 * @returns The title node, if any, and the body blocks
 * @example
 * splitTitledBlock(node); // { title: { type: "detailsSummary", … }, body: […] }
 */
export function splitTitledBlock<
  T extends { type?: string; content?: T[]; text?: string },
>(node: T): { title: T | null; body: T[] } {
  const [first, ...rest] = node.content ?? [];
  const hasTitle =
    first?.type === "detailsSummary" || first?.type === "calloutTitle";
  const title = hasTitle ? first : null;
  const body = hasTitle ? rest : (node.content ?? []);
  const only = body.length === 1 ? body[0] : undefined;
  const isBlank =
    only?.type === "paragraph" && (only.content ?? []).length === 0;
  return { title, body: isBlank ? [] : body };
}

// ---------------------------------------------------------------------------
// Tokenizing
// ---------------------------------------------------------------------------

interface BlockLexer {
  blockTokens(src: string): MarkdownToken[];
}

const blank = (text: string): string => text.replace(/[^\n]/g, " ");

/**
 * Blank out code, keeping every other character at its offset.
 *
 * `</details>` written inside code is text, so it must not close a section.
 */
function maskCode(src: string): string {
  let fence: { char: string; length: number } | null = null;
  const withoutFences = src
    .split("\n")
    .map((line) => {
      // A fence may sit behind quote and list markers.
      const match =
        /^(?:[ \t]|>|[-+*][ \t]|\d{1,9}[.)][ \t])*(`{3,}|~{3,})(.*)$/.exec(
          line,
        );
      const marker = match?.[1] ?? "";
      const info = match?.[2] ?? "";

      if (fence) {
        const closes =
          marker.startsWith(fence.char) &&
          marker.length >= fence.length &&
          info.trim() === "";
        if (closes) fence = null;
        return blank(line);
      }
      if (marker && !(marker.startsWith("`") && info.includes("`"))) {
        fence = { char: marker.charAt(0), length: marker.length };
        return blank(line);
      }
      return line;
    })
    .join("\n");

  // A code span ends at the next run of the same length in its paragraph.
  return withoutFences.replace(
    /(?<![\\`])(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])*?[^`])\1(?!`)/g,
    blank,
  );
}

const DETAILS_OPEN = /^ {0,3}<details(?=[\s>])([^>]*)>/i;
const DETAILS_TAG = /(?<!\\)<(\/?)details(?=[\s>])[^>]*>/gi;
const SUMMARY = /^\s*<summary(?:\s[^>]*)?>([\s\S]*?)<\/summary\s*>/i;

/**
 * Lex block Markdown as the content of a container.
 *
 * marked reads paragraphs only where it considers itself at the top of a
 * container, which a list item switches off and only its own blockquote
 * switches back on. Quoting the source borrows that. The bare first line
 * keeps a body that opens with `[!NOTE]` from being read as a callout.
 */
function lexContainerBody(source: string, lexer: BlockLexer): MarkdownToken[] {
  const body = source.replace(/^(?:[ \t]*\n)+/, "").trimEnd();
  if (!body.trim()) return [];
  const quoted = `>\n${body.replace(/^/gm, "> ")}`;
  return lexer.blockTokens(quoted)[0]?.tokens ?? [];
}

/** A line opening with one of the two tags, through the next blank line. */
const DETAILS_FRAGMENT =
  /^ {0,3}<\/?(?:details|summary)(?:[ \n]|\/?>)[\s\S]*?(?:(?:\n[ \t]*)+\n|$)/i;

/**
 * Read tags that don't make a complete `<details>` element as the text they
 * are. Left to Tiptap, they would be text on the server but be repaired into
 * a section by the browser's HTML parser in the editor.
 */
function tokenizeDetailsFragment(src: string): MarkdownToken | undefined {
  const raw = DETAILS_FRAGMENT.exec(src)?.[0];
  return raw ? { type: "details", raw, literal: raw.trimEnd() } : undefined;
}

/**
 * Read one `<details>` element from the start of `src`.
 *
 * @param src - Markdown source, starting at a block boundary
 * @param lexer - The active lexer
 * @returns A token, or undefined when there is no complete element here
 */
function tokenizeDetails(
  src: string,
  lexer: BlockLexer,
): MarkdownToken | undefined {
  const opening = DETAILS_OPEN.exec(src);
  if (!opening || !/<\/details/i.test(src)) return undefined;

  const masked = maskCode(src);
  const tags = new RegExp(DETAILS_TAG);
  let depth = 0;
  let closing: RegExpExecArray | null = null;
  for (let tag = tags.exec(masked); tag; tag = tags.exec(masked)) {
    depth += tag[1] ? -1 : 1;
    if (depth === 0) {
      closing = tag;
      break;
    }
  }
  if (!closing) return undefined;

  const inner = src.slice(opening[0].length, closing.index);
  const summary = SUMMARY.exec(maskCode(inner).trim() ? inner : "");
  const end = closing.index + closing[0].length;
  const lineEnd = /^[ \t]*(?:\n|$)/.exec(src.slice(end))?.[0] ?? "";

  return {
    type: "details",
    raw: src.slice(0, end) + lineEnd,
    open: /(?:^|\s)open(?=[\s=/]|$)/i.test(opening[1] ?? ""),
    title: summary?.[1] ?? "",
    tokens: lexContainerBody(inner.slice(summary?.[0].length ?? 0), lexer),
  };
}

const CALLOUT_MARKER = new RegExp(
  `^ {0,3}>[ \\t]*\\[!(${CALLOUT_KINDS.join("|")})\\]([+-]?)(?:[ \\t]+([^\\n]*))?[ \\t]*(?:\\n|$)`,
  "i",
);

/**
 * Read one callout from the start of `src`: a quote whose first line is
 * `[!KIND]`, optionally followed by `+` or `-` and a title.
 *
 * @param src - Markdown source, starting at a block boundary
 * @param lexer - The active lexer
 * @returns A token, or undefined when the quote is an ordinary one
 */
function tokenizeCallout(
  src: string,
  lexer: BlockLexer,
): MarkdownToken | undefined {
  const marker = CALLOUT_MARKER.exec(src);
  if (!marker) return undefined;

  // marked decides where the quote ends, lazy continuation lines included.
  // It gets the quote with its first line emptied, and nothing past the next
  // blank line, which always ends a quote.
  const following = src.slice(marker[0].length);
  const rest = following.split(/\n[ \t]*(?=\n|$)/, 1)[0] ?? "";
  const hasBody = /^ {0,3}>/.test(rest);
  const quote = hasBody ? lexer.blockTokens(`>\n${rest}`)[0] : undefined;
  const bodyRaw = quote?.raw?.slice(2) ?? "";
  const lineEnd = following.startsWith(`${bodyRaw}\n`) && bodyRaw ? "\n" : "";

  return {
    type: "callout",
    raw: marker[0] + bodyRaw + lineEnd,
    kind: marker[1],
    fold: marker[2] === "-" ? "closed" : marker[2] === "+" ? "open" : null,
    title: marker[3] ?? "",
    tokens: quote?.tokens ?? [],
  };
}

// ---------------------------------------------------------------------------
// Titles
// ---------------------------------------------------------------------------

type Marks = NonNullable<JSONContent["marks"]>;

/** Inline HTML a title may contain, and the mark each tag stands for. */
const TITLE_TAG_MARKS: Record<string, string> = {
  strong: "bold",
  b: "bold",
  em: "italic",
  i: "italic",
  s: "strike",
  del: "strike",
  mark: "highlight",
  code: "code",
  a: "link",
};

const TITLE_TAG =
  /(?<!\\)<(\/?)(strong|b|em|i|s|del|mark|code|a)(\s[^>]*)?>|(?<!\\)<br\s*\/?>/gi;

/** Private-use characters that stand in for text the lexer must not read. */
const HOLD_START = 0xe100;
const HOLD_PATTERN = /[\ue100-\uf8ff]/g;

function decodeTitleEntities(text: string): string {
  return text
    .replace(/&#(?:x([0-9a-f]{1,6})|(\d{1,7}));/gi, (raw, hex, decimal) => {
      const code = hex ? parseInt(hex, 16) : Number(decimal);
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : raw;
    })
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&");
}

function readAttribute(attributes: string, name: string): string {
  const match = new RegExp(
    `(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`,
    "i",
  ).exec(attributes);
  return decodeTitleEntities(match?.[1] ?? match?.[2] ?? "");
}

function flattenTitleNodes(nodes: JSONContent[]): JSONContent[] {
  return nodes.flatMap((node) => {
    if (node.type === "text") return node.text ? [node] : [];
    if (node.type === "hardBreak") return [{ type: "text", text: " " }];
    return flattenTitleNodes(node.content ?? []);
  });
}

function mergeTitleText(nodes: JSONContent[]): JSONContent[] {
  const merged: JSONContent[] = [];
  for (const node of nodes) {
    const previous = merged.at(-1);
    if (
      previous &&
      JSON.stringify(previous.marks ?? []) === JSON.stringify(node.marks ?? [])
    ) {
      previous.text = `${previous.text ?? ""}${node.text ?? ""}`;
    } else {
      merged.push({ ...node });
    }
  }
  return merged;
}

/**
 * Parse a one-line title into text nodes.
 *
 * A `<summary>` is HTML to every other Markdown reader, and a callout title is
 * Markdown, so both are accepted in either: inline Markdown, plus the inline
 * tags that have a mark. Anything else, such as `<kbd>`, a footnote, or an
 * image, stays as the text the author wrote.
 *
 * @param source - The title's source
 * @param helpers - Parse helpers of the active Markdown manager
 * @returns Text nodes, empty for a blank title
 */
function parseTitle(
  source: string,
  helpers: MarkdownParseHelpers,
): JSONContent[] {
  const held: string[] = [];
  const hold = (text: string): string => {
    held.push(text);
    return String.fromCharCode(HOLD_START + held.length - 1);
  };
  const release = (text: string): string =>
    text.replace(
      HOLD_PATTERN,
      (char) => held[char.charCodeAt(0) - HOLD_START] ?? char,
    );

  const parseText = (text: string, marks: Marks): JSONContent[] => {
    if (!text) return [];
    if (marks.some((mark) => mark.type === "code")) {
      return [{ type: "text", text: decodeTitleEntities(text), marks }];
    }

    const protectedText = text
      .replace(/&#(?:x[0-9a-f]{1,6}|\d{1,7});/gi, (entity) =>
        hold(decodeTitleEntities(entity)),
      )
      .replace(/(?<!\\)<(?=[a-z/!])/gi, (char) => hold(char))
      .replace(/(?<!\\)(?:[!^]\[|\[\^)/g, (opening) => hold(opening));
    const tokens = helpers.tokenizeInline?.(protectedText);
    const nodes = tokens
      ? flattenTitleNodes(helpers.parseInline(tokens))
      : [{ type: "text", text: protectedText }];

    return nodes.map((node) => {
      const own = (node.marks ?? []).map((mark) =>
        mark.type === "link"
          ? {
              ...mark,
              attrs: Object.fromEntries(
                Object.entries(mark.attrs ?? {}).filter(([, v]) => v != null),
              ),
            }
          : mark,
      );
      const outer = marks.filter(
        (mark) => !own.some((candidate) => candidate.type === mark.type),
      );
      const all = [...own, ...outer];
      return {
        type: "text",
        text: release(node.text ?? ""),
        ...(all.length > 0 ? { marks: all } : {}),
      };
    });
  };

  const parseRange = (text: string, marks: Marks): JSONContent[] => {
    const nodes: JSONContent[] = [];
    const tags = new RegExp(TITLE_TAG);
    let cursor = 0;

    for (let tag = tags.exec(text); tag; tag = tags.exec(text)) {
      const [raw, slash, name, attributes = ""] = tag;
      if (!name) {
        nodes.push(...parseText(text.slice(cursor, tag.index), marks));
        nodes.push({ type: "text", text: " " });
        cursor = tag.index + raw.length;
        continue;
      }

      const closing = new RegExp(`</${name}\\s*>`, "i").exec(
        text.slice(tags.lastIndex),
      );
      // A stray tag, or attributes where none are read, is text, like any
      // HTML Jant doesn't know.
      const isLink = name.toLowerCase() === "a";
      if (slash || !closing || (attributes.trim() && !isLink)) continue;

      const markType = TITLE_TAG_MARKS[name.toLowerCase()] ?? "";
      const href = sanitizeRichTextHref(readAttribute(attributes, "href"));
      const title = readAttribute(attributes, "title");
      const inner = text.slice(tags.lastIndex, tags.lastIndex + closing.index);
      const nextMarks: Marks =
        markType === "link" && !href
          ? marks
          : [
              markType === "link"
                ? { type: "link", attrs: { href, ...(title && { title }) } }
                : { type: markType },
              ...marks,
            ];

      nodes.push(...parseText(text.slice(cursor, tag.index), marks));
      nodes.push(...parseRange(inner, nextMarks));
      cursor = tags.lastIndex + closing.index + closing[0].length;
      tags.lastIndex = cursor;
    }

    nodes.push(...parseText(text.slice(cursor), marks));
    return nodes;
  };

  return mergeTitleText(parseRange(source.replace(/\s+/g, " ").trim(), []));
}

/**
 * Write Markdown syntax in a summary's text as character references.
 *
 * Jant reads Markdown inside a `<summary>` and other renderers don't, so a
 * backslash escape would show up in theirs. `&#42;` is an asterisk to both.
 */
function encodeSummaryText(text: string): string {
  const reference = (char: string): string => `&#${char.charCodeAt(0)};`;
  return escapeHtml(text)
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[*`~]/g, reference)
    .replace(/(?<![\p{L}\p{N}])_|_(?![\p{L}\p{N}])/gu, reference)
    .replace(/\\(?=[!-/:-@[-`{-~])/g, reference)
    .replace(/={2,}/g, (run) => reference("=").repeat(run.length))
    .replace(/\[(?=\^|[^\]]*\]\()/g, reference)
    .replace(/\^(?=\[)/g, reference);
}

const SUMMARY_MARK_TAGS: Record<string, string> = {
  bold: "strong",
  italic: "em",
  strike: "s",
  highlight: "mark",
  code: "code",
};

/** Write a summary's text nodes as the inline HTML every reader accepts. */
function serializeSummary(nodes: JSONContent[]): string {
  return nodes
    .map((node) => {
      const marks = node.marks ?? [];
      const isCode = marks.some((mark) => mark.type === "code");
      const text = (node.text ?? "").replace(/\s+/g, " ");
      return marks.reduce(
        (html, mark) => {
          if (mark.type === "link") {
            const href = sanitizeRichTextHref(String(mark.attrs?.href ?? ""));
            if (!href) return html;
            const title = mark.attrs?.title
              ? ` title="${escapeHtml(String(mark.attrs.title))}"`
              : "";
            return `<a href="${escapeHtml(href)}"${title}>${html}</a>`;
          }
          const tag = SUMMARY_MARK_TAGS[mark.type];
          return tag ? `<${tag}>${html}</${tag}>` : html;
        },
        isCode ? escapeHtml(text) : encodeSummaryText(text),
      );
    })
    .join("")
    .trim();
}

// ---------------------------------------------------------------------------
// Schema nodes
// ---------------------------------------------------------------------------

function parseBody(
  token: MarkdownToken,
  helpers: MarkdownParseHelpers,
): JSONContent[] {
  const parseBlocks = helpers.parseBlockChildren ?? helpers.parseChildren;
  const blocks = parseBlocks(token.tokens ?? []);
  return blocks.length > 0 ? blocks : [helpers.createNode("paragraph")];
}

function renderBody(
  node: JSONContent,
  helpers: MarkdownRendererHelpers,
): string {
  const { title, body } = splitTitledBlock(node);
  const offset = title ? 1 : 0;
  return body
    .map((child, index) => helpers.renderChild?.(child, index + offset) ?? "")
    .join("\n\n");
}

/** The title line of a collapsible section. */
export const MarkdownDetailsSummary = Node.create({
  name: "detailsSummary",
  content: "text*",
  defining: true,
  selectable: false,

  parseHTML() {
    return [{ tag: "summary" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["summary", HTMLAttributes, 0];
  },
});

/** A collapsible section, written as `<details>` in Markdown. */
export const MarkdownDetails = Node.create({
  name: "details",
  group: "block",
  content: "detailsSummary block+",
  defining: true,

  addAttributes() {
    return {
      open: {
        default: false,
        parseHTML: (element) => element.hasAttribute("open"),
        renderHTML: (attributes) => (attributes.open ? { open: "" } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: "details" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["details", HTMLAttributes, 0];
  },

  markdownTokenizer: {
    name: "details",
    level: "block",
    // marked already ends a paragraph at a `<details>` line.
    start: () => -1,
    tokenize: (src, _tokens, lexer) =>
      tokenizeDetails(src, lexer as unknown as BlockLexer) ??
      tokenizeDetailsFragment(src),
  },

  parseMarkdown: (token, helpers) =>
    typeof token.literal === "string"
      ? helpers.createNode("paragraph", undefined, [
          helpers.createTextNode(token.literal),
        ])
      : helpers.createNode("details", { open: token.open === true }, [
          helpers.createNode(
            "detailsSummary",
            undefined,
            parseTitle(String(token.title ?? ""), helpers),
          ),
          ...parseBody(token, helpers),
        ]),

  renderMarkdown: (node, helpers) => {
    const { title } = splitTitledBlock(node);
    const summary = serializeSummary(title?.content ?? []);
    const head = [
      node.attrs?.open === true ? "<details open>" : "<details>",
      ...(summary ? [`<summary>${summary}</summary>`] : []),
    ].join("\n");
    return [head, renderBody(node, helpers), "</details>"]
      .filter(Boolean)
      .join("\n\n");
  },
});

/** The title line of a callout. Empty, it shows the kind's name. */
export const MarkdownCalloutTitle = Node.create({
  name: "calloutTitle",
  content: "text*",
  defining: true,
  selectable: false,

  parseHTML() {
    return [{ tag: ".callout-title", priority: 60 }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      "p",
      mergeAttributes(HTMLAttributes, { class: "callout-title" }),
      0,
    ];
  },
});

/** A callout, written as `> [!NOTE]` in Markdown. */
export const MarkdownCallout = Node.create({
  name: "callout",
  group: "block",
  content: "calloutTitle block+",
  defining: true,

  addAttributes() {
    return {
      // As typed, so `[!note]` and `[!NOTE]` are each written back unchanged.
      kind: {
        default: "NOTE",
        parseHTML: (element) =>
          getCalloutKind(element.getAttribute("data-callout")).toUpperCase(),
        renderHTML: (attributes) => ({
          "data-callout": getCalloutKind(attributes.kind),
        }),
      },
      fold: {
        default: null,
        parseHTML: (element) =>
          getCalloutFold(element.getAttribute("data-callout-fold")),
        renderHTML: (attributes) => {
          const fold = getCalloutFold(attributes.fold);
          return fold ? { "data-callout-fold": fold } : {};
        },
      },
    };
  },

  parseHTML() {
    // Ahead of `details`, which a collapsible callout is published as.
    return [{ tag: ".callout[data-callout]", priority: 60 }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes, { class: "callout" }), 0];
  },

  markdownTokenizer: {
    name: "callout",
    level: "block",
    // marked already ends a paragraph at a quote.
    start: () => -1,
    tokenize: (src, _tokens, lexer) =>
      tokenizeCallout(src, lexer as unknown as BlockLexer),
  },

  parseMarkdown: (token, helpers) =>
    helpers.createNode(
      "callout",
      { kind: String(token.kind), fold: getCalloutFold(token.fold) },
      [
        helpers.createNode(
          "calloutTitle",
          undefined,
          parseTitle(String(token.title ?? ""), helpers),
        ),
        ...parseBody(token, helpers),
      ],
    ),

  renderMarkdown: (node, helpers) => {
    const { title } = splitTitledBlock(node);
    const written = String(node.attrs?.kind ?? "");
    const kind =
      written.toLowerCase() === getCalloutKind(written)
        ? written
        : getCalloutKind(written).toUpperCase();
    const fold = getCalloutFold(node.attrs?.fold);
    const marker = `[!${kind}]${fold === "closed" ? "-" : fold ? "+" : ""}`;
    const titleText = title?.content
      ? helpers.renderChildren(title.content).replace(/\s+/g, " ").trim()
      : "";
    const body = renderBody(node, helpers);
    return [
      titleText ? `${marker} ${titleText}` : marker,
      ...(body ? body.split("\n") : []),
    ]
      .map((line) => (line.trim() ? `> ${line}` : ">"))
      .join("\n");
  },
});
