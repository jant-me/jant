/**
 * Editor side of collapsible sections and callouts.
 *
 * The schema, Markdown and paste rules come from `lib/details-callout.ts`.
 * This adds what an author works with: a body that is always visible while
 * editing, a small picker for what the published block does (starts open or
 * collapsed, which kind of callout), and the keys that cross between a title
 * and its body.
 *
 * Boundary keys follow the model in `structural-keymap.ts`:
 *   - Enter in a title moves on to the body.
 *   - Backspace at the start of a title removes the block and keeps what is
 *     in it. At the start of the body it joins the line to the title.
 *   - Backspace after the block joins the line to the end of its body.
 *   - Enter on an empty last line leaves the block, as in a quote.
 */

import { Extension, InputRule, type Editor } from "@tiptap/core";
import {
  Fragment,
  type Node as ProseMirrorNode,
  type ResolvedPos,
  type Schema,
} from "@tiptap/pm/model";
import { TextSelection, type EditorState } from "@tiptap/pm/state";
import type { Transaction } from "@tiptap/pm/state";
import type { EditorView, NodeView } from "@tiptap/pm/view";
import {
  CALLOUT_KINDS,
  DEFAULT_DETAILS_CALLOUT_LABELS,
  getCalloutFold,
  getCalloutKind,
  getCalloutName,
  MarkdownCallout,
  MarkdownDetails,
  type DetailsCalloutLabels,
} from "../../lib/details-callout.js";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    detailsCallout: {
      /** Put the current blocks in a new collapsible section. */
      insertDetails: () => ReturnType;
      /** Put the current blocks in a new callout. */
      insertCallout: () => ReturnType;
    };
  }
}

export interface DetailsCalloutOptions {
  labels: DetailsCalloutLabels;
}

// ---------------------------------------------------------------------------
// Node view
// ---------------------------------------------------------------------------

const CHEVRON =
  '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';

interface Picker {
  dom: HTMLElement;
  select: globalThis.HTMLSelectElement;
}

function createPicker(
  label: string,
  options: ReadonlyArray<{ value: string; label: string }>,
  onPick: (value: string) => void,
  onEscape: () => void,
): Picker {
  const dom = document.createElement("span");
  dom.className = "tiptap-block-picker";

  const select = document.createElement("select");
  select.setAttribute("aria-label", label);
  for (const { value, label: text } of options) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = text;
    select.appendChild(option);
  }
  select.addEventListener("change", () => onPick(select.value));
  select.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    onEscape();
  });

  const chevron = document.createElement("span");
  chevron.setAttribute("aria-hidden", "true");
  chevron.innerHTML = CHEVRON;
  dom.appendChild(select);
  dom.appendChild(chevron);
  return { dom, select };
}

class TitledBlockView implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;

  private node: ProseMirrorNode;
  private readonly controls: HTMLElement;
  private readonly kindPicker: Picker | null;
  private readonly statePicker: Picker;

  constructor(
    node: ProseMirrorNode,
    private readonly view: EditorView,
    private readonly getPos: () => number | undefined,
    private readonly labels: DetailsCalloutLabels,
  ) {
    this.node = node;
    this.dom = document.createElement("div");
    this.contentDOM = document.createElement("div");
    this.contentDOM.className = "tiptap-titled-content";
    this.controls = document.createElement("div");
    // `not-prose` keeps reader typography out of the pickers.
    this.controls.className = "tiptap-titled-controls not-prose";
    this.controls.contentEditable = "false";

    const focusEditor = () => this.view.focus();
    this.kindPicker =
      node.type.name === "callout"
        ? createPicker(
            labels.kindLabel,
            CALLOUT_KINDS.map((kind) => ({
              value: kind,
              label: getCalloutName(kind),
            })),
            (kind) => this.setAttributes({ kind: kind.toUpperCase() }),
            focusEditor,
          )
        : null;
    this.statePicker = createPicker(
      labels.stateLabel,
      [
        { value: "closed", label: labels.collapsed },
        { value: "open", label: labels.open },
      ],
      (value) => this.setOpen(value === "open"),
      focusEditor,
    );
    if (this.kindPicker) this.controls.appendChild(this.kindPicker.dom);
    this.controls.appendChild(this.statePicker.dom);

    // The arrow is drawn beside the title, outside its text.
    this.contentDOM.addEventListener("mousedown", (event) => {
      const title = this.contentDOM.firstElementChild;
      if (this.node.type.name !== "details") return;
      if (!title || event.target !== title) return;
      const textStart =
        title.getBoundingClientRect().left +
        parseFloat(getComputedStyle(title).paddingInlineStart || "0");
      if (event.clientX >= textStart) return;
      event.preventDefault();
      this.setOpen(!this.isOpen());
    });

    this.dom.appendChild(this.controls);
    this.dom.appendChild(this.contentDOM);
    this.sync();
  }

  update(node: ProseMirrorNode): boolean {
    if (node.type !== this.node.type) return false;
    this.node = node;
    this.sync();
    return true;
  }

  stopEvent(event: Event): boolean {
    return (
      event.target instanceof globalThis.Node &&
      this.controls.contains(event.target)
    );
  }

  ignoreMutation(
    mutation:
      | globalThis.MutationRecord
      | { type: "selection"; target: globalThis.Node },
  ): boolean {
    if (mutation.type === "selection") return false;
    return !this.contentDOM.contains(mutation.target);
  }

  private isOpen(): boolean {
    return this.node.type.name === "details"
      ? this.node.attrs.open === true
      : getCalloutFold(this.node.attrs.fold) === "open";
  }

  private setOpen(open: boolean): void {
    this.setAttributes(
      this.node.type.name === "details"
        ? { open }
        : { fold: open ? "open" : "closed" },
    );
  }

  private setAttributes(attributes: Record<string, unknown>): void {
    const pos = this.getPos();
    if (pos === undefined) return;
    this.view.dispatch(
      this.view.state.tr.setNodeMarkup(pos, undefined, {
        ...this.node.attrs,
        ...attributes,
      }),
    );
  }

  private sync(): void {
    const isCallout = this.node.type.name === "callout";
    const kind = getCalloutKind(this.node.attrs.kind);
    const open = this.isOpen();

    this.dom.className = isCallout ? "callout" : "tiptap-details";
    if (isCallout) this.dom.dataset.callout = kind;
    this.dom.dataset.open = String(open);

    const placeholder = isCallout
      ? getCalloutName(kind)
      : this.labels.summaryPlaceholder;
    this.dom.style.setProperty(
      "--tiptap-title-placeholder",
      JSON.stringify(placeholder),
    );
    this.dom.toggleAttribute(
      "data-title-empty",
      this.node.firstChild?.content.size === 0,
    );

    if (this.kindPicker) this.kindPicker.select.value = kind;
    this.statePicker.select.value = open ? "open" : "closed";
    // A callout that is always open has no starting state to pick.
    this.statePicker.dom.hidden =
      isCallout && getCalloutFold(this.node.attrs.fold) === null;
  }
}

/** Collapsible section with its editing controls. */
export const EditorDetails = MarkdownDetails.extend<DetailsCalloutOptions>({
  addOptions() {
    return { labels: DEFAULT_DETAILS_CALLOUT_LABELS };
  },
  addNodeView() {
    const { labels } = this.options;
    return ({ node, view, getPos }) =>
      new TitledBlockView(node, view, getPos, labels);
  },
});

/** Callout with its editing controls. */
export const EditorCallout = MarkdownCallout.extend<DetailsCalloutOptions>({
  addOptions() {
    return { labels: DEFAULT_DETAILS_CALLOUT_LABELS };
  },
  addNodeView() {
    const { labels } = this.options;
    return ({ node, view, getPos }) =>
      new TitledBlockView(node, view, getPos, labels);
  },
});

// ---------------------------------------------------------------------------
// Editing
// ---------------------------------------------------------------------------

function isTitledBlock(node: ProseMirrorNode | null | undefined): boolean {
  return node?.type.name === "details" || node?.type.name === "callout";
}

function isTitle(node: ProseMirrorNode): boolean {
  return (
    node.type.name === "detailsSummary" || node.type.name === "calloutTitle"
  );
}

/** A position in the title of a section or callout, or null. */
function findTitle($pos: ResolvedPos): { depth: number } | null {
  return isTitle($pos.parent) && isTitledBlock($pos.node(-1))
    ? { depth: $pos.depth - 1 }
    : null;
}

/** Text nodes only: what a title can hold. */
function toTitleContent(content: Fragment): Fragment | null {
  let valid = true;
  content.forEach((node) => {
    if (!node.isText) valid = false;
  });
  return valid ? content : null;
}

function createTitledBlock(
  schema: Schema,
  name: "details" | "callout",
  body: Fragment,
  attrs: Record<string, unknown> = {},
  title: Fragment = Fragment.empty,
): ProseMirrorNode | null {
  const type = schema.nodes[name];
  const titleType =
    schema.nodes[name === "details" ? "detailsSummary" : "calloutTitle"];
  const paragraph = schema.nodes.paragraph;
  if (!type || !titleType || !paragraph) return null;

  const blocks = body.childCount > 0 ? body : Fragment.from(paragraph.create());
  const content = Fragment.from(titleType.create(null, title)).append(blocks);
  return type.validContent(content) ? type.create(attrs, content) : null;
}

/**
 * Wrap the selected blocks and put the caret in the new title.
 *
 * Climbs to the first container that can hold the block: a list item has to
 * start with a paragraph, so a caret there takes the whole list along.
 */
function wrapSelection(
  state: EditorState,
  tr: Transaction,
  name: "details" | "callout",
): boolean {
  const { $from, $to } = tr.selection;
  for (let depth = $from.sharedDepth($to.pos); depth >= 0; depth -= 1) {
    const parent = $from.node(depth);
    if (parent.isTextblock) continue;

    const startIndex = $from.index(depth);
    const endIndex = $to.indexAfter(depth);
    if (startIndex >= endIndex) continue;
    const start = $from.posAtIndex(startIndex, depth);
    const end = $to.posAtIndex(endIndex, depth);
    const block = createTitledBlock(
      state.schema,
      name,
      tr.doc.slice(start, end).content,
    );
    if (!block || !parent.canReplaceWith(startIndex, endIndex, block.type)) {
      continue;
    }

    tr.replaceWith(start, end, block);
    tr.setSelection(TextSelection.create(tr.doc, start + 2)).scrollIntoView();
    return true;
  }
  return false;
}

function handleTitleEnter(editor: Editor): boolean {
  const { state } = editor;
  const { $from, $to } = state.selection;
  if (!findTitle($from) || !$from.sameParent($to)) return false;

  const paragraph = state.schema.nodes.paragraph;
  if (!paragraph) return false;
  const tr = state.tr.deleteSelection();
  const $cursor = tr.selection.$from;
  const bodyStart = $cursor.after();
  const rest = $cursor.parent.content.cut($cursor.parentOffset);
  const first = tr.doc.nodeAt(bodyStart);

  if (rest.size > 0 || first?.type !== paragraph || first.content.size > 0) {
    tr.insert(bodyStart, paragraph.create(null, rest));
    tr.delete($cursor.pos, $cursor.end());
  }
  const caret = tr.mapping.map(bodyStart, -1) + 1;
  tr.setSelection(TextSelection.create(tr.doc, caret)).scrollIntoView();
  editor.view.dispatch(tr);
  return true;
}

/** Remove the block around a title, leaving its text and body in place. */
function unwrapAtTitle(editor: Editor, depth: number): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const block = $from.node(depth);
  const title = block.firstChild;
  const paragraph = state.schema.nodes.paragraph;
  if (!title || !paragraph) return false;

  const body = block.content.cut(title.nodeSize);
  const content =
    title.content.size > 0
      ? Fragment.from(paragraph.create(null, title.content)).append(body)
      : body;
  const container = $from.node(depth - 1);
  const index = $from.index(depth - 1);
  if (!container.canReplace(index, index + 1, content)) return false;

  const start = $from.before(depth);
  const tr = state.tr.replaceWith(start, $from.after(depth), content);
  tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1)));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

/** Join the body's first line to the title, from either side of the break. */
function joinFirstLineToTitle(editor: Editor, blockDepth: number): boolean {
  const { state } = editor;
  const { $from } = state.selection;
  const block = $from.node(blockDepth);
  const title = block.firstChild;
  const line = block.maybeChild(1);
  if (!title || !line?.isTextblock) return false;

  const titleEnd = $from.start(blockDepth) + title.nodeSize - 1;
  const lineStart = titleEnd + 1;
  const text = toTitleContent(line.content);
  const tr = state.tr;
  if (text && !line.type.spec.code) {
    const isOnlyLine = block.childCount === 2;
    if (isOnlyLine) tr.delete(lineStart + 1, lineStart + 1 + line.content.size);
    else tr.delete(lineStart, lineStart + line.nodeSize);
    tr.insert(titleEnd, text);
  }
  tr.setSelection(TextSelection.create(tr.doc, titleEnd));
  editor.view.dispatch(tr.scrollIntoView());
  return true;
}

function handleBackspace(editor: Editor): boolean {
  const { selection } = editor.state;
  const { $from } = selection;
  if (!selection.empty || $from.parentOffset !== 0) return false;
  if (!$from.parent.isTextblock) return false;

  const title = findTitle($from);
  if (title) return unwrapAtTitle(editor, title.depth);
  if ($from.depth < 1) return false;

  const container = $from.node(-1);
  const index = $from.index(-1);
  if (isTitledBlock(container) && index === 1) {
    return joinFirstLineToTitle(editor, $from.depth - 1);
  }
  // The line after a block joins the last line inside it.
  return index > 0 && isTitledBlock(container.child(index - 1))
    ? editor.commands.joinTextblockBackward()
    : false;
}

function handleDelete(editor: Editor): boolean {
  const { selection } = editor.state;
  const { $from } = selection;
  const title = findTitle($from);
  if (!selection.empty || !title) return false;
  if ($from.parentOffset !== $from.parent.content.size) return false;
  return joinFirstLineToTitle(editor, title.depth);
}

const CALLOUT_LINE = new RegExp(
  `^\\[!(${CALLOUT_KINDS.join("|")})\\]([+-]?)(?:\\s+|$)`,
  "i",
);

/**
 * Turn a quote whose first line reads `[!NOTE]` into the callout it spells.
 *
 * @param tr - Transaction to add the change to
 * @param $pos - Position in the quote's first line
 * @param caret - Whether typing goes on in the title or in the body
 * @returns True when the quote was converted
 */
function convertQuote(
  tr: Transaction,
  $pos: ResolvedPos,
  caret: "title" | "body",
): boolean {
  if ($pos.depth < 2 || $pos.index(-1) !== 0) return false;
  const quote = $pos.node(-1);
  const line = $pos.parent;
  if (quote.type.name !== "blockquote" || line.type.name !== "paragraph") {
    return false;
  }

  // The title ends at the first line break, or at anything it can't hold.
  let titleSize = 0;
  line.forEach((node, offset) => {
    if (node.isText && offset === titleSize) titleSize += node.nodeSize;
  });
  const newline = line.textBetween(0, titleSize).indexOf("\n");
  if (newline >= 0) titleSize = newline;
  if ($pos.parentOffset > titleSize) return false;

  const match = CALLOUT_LINE.exec(line.textBetween(0, titleSize));
  if (!match) return false;

  const hasBreak =
    newline >= 0 || line.nodeAt(titleSize)?.type.name === "hardBreak";
  const afterBreak = line.content.cut(titleSize + (hasBreak ? 1 : 0));
  const rest = quote.content.cut(line.nodeSize);
  const body =
    afterBreak.size > 0
      ? Fragment.from(line.type.create(null, afterBreak)).append(rest)
      : rest;
  const callout = createTitledBlock(
    line.type.schema,
    "callout",
    body,
    {
      kind: match[1],
      fold: match[2] === "-" ? "closed" : match[2] === "+" ? "open" : null,
    },
    line.content.cut(match[0].length, titleSize),
  );
  if (!callout) return false;

  const start = $pos.before(-1);
  tr.replaceWith(start, $pos.after(-1), callout);
  const title = callout.firstChild as ProseMirrorNode;
  const target = caret === "title" ? start + 2 : start + 1 + title.nodeSize + 1;
  tr.setSelection(TextSelection.near(tr.doc.resolve(target)));
  return true;
}

/** Commands, boundary keys and the `[!NOTE]` shorthand for both blocks. */
export const DetailsCalloutEditing = Extension.create({
  name: "detailsCalloutEditing",
  // Ahead of the general boundary keys, which don't know about titles.
  priority: 1010,

  addCommands() {
    return {
      insertDetails:
        () =>
        ({ state, tr }) =>
          wrapSelection(state, tr, "details"),
      insertCallout:
        () =>
        ({ state, tr }) =>
          wrapSelection(state, tr, "callout"),
    };
  },

  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        if (handleTitleEnter(editor)) return true;
        const { tr, selection } = editor.state;
        // Only at the end of the line that spells it, never in later text.
        const { $from } = selection;
        const before = $from.parent.textBetween(0, $from.parentOffset);
        if (
          !selection.empty ||
          !CALLOUT_LINE.test(before) ||
          !convertQuote(tr, $from, "body")
        ) {
          return false;
        }
        editor.view.dispatch(tr.scrollIntoView());
        return true;
      },
      // A title is one line, so there is no break to insert.
      "Shift-Enter": ({ editor }) => handleTitleEnter(editor),
      Backspace: ({ editor }) =>
        editor.commands.undoInputRule() || handleBackspace(editor),
      Delete: ({ editor }) => handleDelete(editor),
    };
  },

  addInputRules() {
    return [
      new InputRule({
        find: new RegExp(
          `^\\[!(?:${CALLOUT_KINDS.join("|")})\\][+-]?\\s$`,
          "i",
        ),
        handler: ({ state }) =>
          // The typed space is not in the document yet; the marker is.
          convertQuote(state.tr, state.selection.$from, "title")
            ? undefined
            : null,
      }),
    ];
  },
});
