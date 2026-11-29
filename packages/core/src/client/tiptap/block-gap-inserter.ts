/**
 * Block Gap Inserter Extension
 *
 * Reveals a quiet insertion line + `+` affordance when hovering the gap between
 * two adjacent non-paragraph top-level blocks (or the outer edge of a leading /
 * trailing non-paragraph block), and lets the author click or tap the gap to
 * insert an empty paragraph with the cursor ready to type.
 *
 * Keeps the writing canvas clean:
 *   - Never appears next to an ordinary `paragraph` (clicking into it and
 *     pressing Enter is already one keystroke).
 *   - Never appears between or after `footnoteDefinition` blocks at the bottom
 *     of the document.
 *   - Mounted as an overlay inside the editor's host container (never inside
 *     `.tiptap`), so ProseMirror DOM, CSS sibling selectors, margin collapsing,
 *     and text selection stay completely untouched.
 */

import { Extension } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as ProseMirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import type { EditorView } from "@tiptap/pm/view";
import {
  getFixedFloatingContainerRect,
  getVisibleClipRect,
  type FloatingContainerRect,
} from "./floating-position.js";

const blockGapInserterKey = new PluginKey("blockGapInserter");

export const DEFAULT_INSERT_PARAGRAPH_LABEL = "Insert paragraph";

const BAR_HEIGHT_PX = 20;
const PILL_WIDTH_PX = 20;
const HORIZONTAL_PADDING_PX = 12;
const MIN_BETWEEN_HIT_HALF_PX = 9;
const MAX_BLOCK_INVASION_PX = 6;
const MAX_BLOCK_INVASION_RATIO = 0.25;
const EDGE_OUTER_REACH_PX = 18;
const EDGE_INNER_REACH_PX = 6;
const MIN_DIRECT_CLICK_GAP_PX = 4;
const DIRECT_TAP_MAX_MOVE_PX = 4;

const FLOATING_UI_SELECTOR = [
  '[data-editor-floating-ui="true"]',
  ".tiptap-slash-menu",
  ".tiptap-bubble-menu",
  ".tiptap-link-input",
  ".tiptap-table-controls",
  ".tiptap-table-options",
  ".tiptap-table-size-picker",
  ".tiptap-image-toolbar",
  ".tiptap-code-block-controls",
].join(", ");

const BLOCKING_POPUP_SELECTOR = [
  ".tiptap-slash-menu",
  ".tiptap-bubble-menu",
  ".tiptap-link-input",
  ".tiptap-table-options",
  ".tiptap-table-size-picker",
].join(", ");

const ICON_PLUS = `<svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M8 3.25v9.5M3.25 8h9.5"/></svg>`;

export type BlockGapKind = "leading" | "between" | "trailing";

export interface BlockGapBoundary {
  /** ProseMirror document offset where a new paragraph would be inserted. */
  pos: number;
  /** Whether the gap sits at doc start, between two blocks, or at doc end. */
  kind: BlockGapKind;
  /** Start offset of the preceding top-level block, or null for leading. */
  prevPos: number | null;
  /** Node type name of the preceding top-level block, or null for leading. */
  prevType: string | null;
  /** Start offset of the following top-level block, or null for trailing. */
  nextPos: number | null;
  /** Node type name of the following top-level block, or null for trailing. */
  nextType: string | null;
}

export interface VerticalBlockBox {
  top: number;
  bottom: number;
  height: number;
}

export interface MeasuredBlockGap {
  boundary: BlockGapBoundary;
  /** Viewport Y coordinate of the visual center of the insertion line. */
  centerY: number;
  /** Viewport vertical bounds of the hover hit band. */
  hitTop: number;
  hitBottom: number;
  /** Viewport vertical bounds of bare open space for hover-less tap fallback. */
  directTop: number | null;
  directBottom: number | null;
}

export interface BlockGapInserterOptions {
  /** Accessible label and tooltip for the gap insertion button. */
  label: string;
}

function isPlainParagraph(node: ProseMirrorNode | null): boolean {
  return node?.type.name === "paragraph";
}

function isFootnoteDefinition(node: ProseMirrorNode | null): boolean {
  return node?.type.name === "footnoteDefinition";
}

/**
 * Collects top-level document boundaries where no ordinary paragraph separates
 * neighboring structural/atom blocks (or caps a leading/trailing structural
 * block). Footnote definitions at the end of the document never offer a gap
 * below them, though a non-paragraph body block right before the first
 * footnote still offers a gap above the footnotes.
 *
 * @param doc - ProseMirror document node
 * @returns Ordered list of qualifying block-gap boundaries
 * @example
 * collectBlockGapBoundaries(editor.state.doc);
 */
export function collectBlockGapBoundaries(
  doc: ProseMirrorNode,
): BlockGapBoundary[] {
  const blocks: Array<{ node: ProseMirrorNode; pos: number; end: number }> = [];
  doc.forEach((node, offset) => {
    blocks.push({ node, pos: offset, end: offset + node.nodeSize });
  });

  if (blocks.length === 0) return [];

  const boundaries: BlockGapBoundary[] = [];
  const first = blocks[0];
  if (
    first &&
    !isPlainParagraph(first.node) &&
    !isFootnoteDefinition(first.node)
  ) {
    boundaries.push({
      pos: 0,
      kind: "leading",
      prevPos: null,
      prevType: null,
      nextPos: first.pos,
      nextType: first.node.type.name,
    });
  }

  for (let i = 0; i < blocks.length - 1; i += 1) {
    const prev = blocks[i];
    const next = blocks[i + 1];
    if (
      prev &&
      next &&
      !isPlainParagraph(prev.node) &&
      !isFootnoteDefinition(prev.node) &&
      !isPlainParagraph(next.node)
    ) {
      boundaries.push({
        pos: prev.end,
        kind: "between",
        prevPos: prev.pos,
        prevType: prev.node.type.name,
        nextPos: next.pos,
        nextType: next.node.type.name,
      });
    }
  }

  const last = blocks[blocks.length - 1];
  if (
    last &&
    !isPlainParagraph(last.node) &&
    !isFootnoteDefinition(last.node)
  ) {
    boundaries.push({
      pos: last.end,
      kind: "trailing",
      prevPos: last.pos,
      prevType: last.node.type.name,
      nextPos: null,
      nextType: null,
    });
  }

  return boundaries;
}

/**
 * Computes the visual center and hover/tap hit bands for one block boundary.
 *
 * @param boundary - Qualifying top-level document boundary
 * @param prevBox - Visual box of the preceding block, if any
 * @param nextBox - Visual box of the following block, if any
 * @param clipTop - Top edge of the visible editor scrollport (viewport Y)
 * @param clipBottom - Bottom edge of the visible editor scrollport (viewport Y)
 * @returns Measured gap geometry, or null when the boundary is off-screen
 * @example
 * measureBlockGap(boundary, prevBox, nextBox, 0, window.innerHeight);
 */
export function measureBlockGap(
  boundary: BlockGapBoundary,
  prevBox: VerticalBlockBox | null,
  nextBox: VerticalBlockBox | null,
  clipTop: number,
  clipBottom: number,
): MeasuredBlockGap | null {
  let centerY: number;
  let hitTop: number;
  let hitBottom: number;
  let directTop: number | null = null;
  let directBottom: number | null = null;

  if (boundary.kind === "between") {
    if (!prevBox || !nextBox) return null;
    const rawGapTop = prevBox.bottom;
    const rawGapBottom = nextBox.top;
    centerY = (rawGapTop + rawGapBottom) / 2;

    const maxPrevInvade = Math.min(
      MAX_BLOCK_INVASION_PX,
      prevBox.height * MAX_BLOCK_INVASION_RATIO,
    );
    const maxNextInvade = Math.min(
      MAX_BLOCK_INVASION_PX,
      nextBox.height * MAX_BLOCK_INVASION_RATIO,
    );

    hitTop = Math.max(
      rawGapTop - maxPrevInvade,
      Math.min(rawGapTop, centerY - MIN_BETWEEN_HIT_HALF_PX),
    );
    hitBottom = Math.min(
      rawGapBottom + maxNextInvade,
      Math.max(rawGapBottom, centerY + MIN_BETWEEN_HIT_HALF_PX),
    );

    if (rawGapBottom - rawGapTop >= MIN_DIRECT_CLICK_GAP_PX) {
      directTop = rawGapTop;
      directBottom = rawGapBottom;
    }
  } else if (boundary.kind === "leading") {
    if (!nextBox || nextBox.top < clipTop - 1 || nextBox.top > clipBottom + 1) {
      return null;
    }
    const availableAbove = Math.max(0, nextBox.top - clipTop);
    centerY =
      availableAbove >= BAR_HEIGHT_PX / 2
        ? nextBox.top - Math.min(10, availableAbove / 2)
        : Math.max(clipTop + 4, nextBox.top - 4);
    const innerReach = Math.min(
      EDGE_INNER_REACH_PX,
      nextBox.height * MAX_BLOCK_INVASION_RATIO,
    );
    hitTop = Math.min(
      nextBox.top - EDGE_OUTER_REACH_PX,
      centerY - BAR_HEIGHT_PX / 2,
    );
    hitBottom = Math.max(nextBox.top + innerReach, centerY + 4);
  } else {
    if (
      !prevBox ||
      prevBox.bottom < clipTop - 1 ||
      prevBox.bottom > clipBottom + 1
    ) {
      return null;
    }
    const availableBelow = Math.max(0, clipBottom - prevBox.bottom);
    centerY =
      availableBelow >= BAR_HEIGHT_PX / 2
        ? prevBox.bottom + Math.min(10, availableBelow / 2)
        : Math.min(clipBottom - 4, prevBox.bottom + 4);
    const innerReach = Math.min(
      EDGE_INNER_REACH_PX,
      prevBox.height * MAX_BLOCK_INVASION_RATIO,
    );
    hitTop = Math.min(prevBox.bottom - innerReach, centerY - 4);
    hitBottom = Math.max(
      prevBox.bottom + EDGE_OUTER_REACH_PX,
      centerY + BAR_HEIGHT_PX / 2,
    );
  }

  if (centerY < clipTop || centerY > clipBottom) return null;

  return {
    boundary,
    centerY,
    hitTop,
    hitBottom,
    directTop,
    directBottom,
  };
}

/**
 * Selects the closest measured gap whose hit band contains `pointerY`.
 *
 * @param gaps - Measured visible gaps in the document
 * @param pointerY - Pointer viewport Y coordinate
 * @param mode - `"hover"` uses the full hover band; `"direct"` matches only open margin space
 * @returns Matching gap, or null if none match
 * @example
 * pickBlockGapAtY(gaps, event.clientY, "hover");
 */
export function pickBlockGapAtY(
  gaps: readonly MeasuredBlockGap[],
  pointerY: number,
  mode: "hover" | "direct" = "hover",
): MeasuredBlockGap | null {
  let best: MeasuredBlockGap | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;

  for (const gap of gaps) {
    const minY = mode === "direct" ? gap.directTop : gap.hitTop;
    const maxY = mode === "direct" ? gap.directBottom : gap.hitBottom;
    if (minY === null || maxY === null) continue;
    if (pointerY < minY || pointerY > maxY) continue;

    const distance = Math.abs(pointerY - gap.centerY);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = gap;
    }
  }

  return best;
}

/**
 * Inserts an empty paragraph at a qualifying top-level boundary and places the
 * text selection inside it as a single undoable transaction.
 *
 * @param view - ProseMirror editor view
 * @param insertPos - Document offset where the paragraph should be inserted
 * @returns True if a paragraph was inserted
 * @example
 * insertParagraphAtGap(view, gap.boundary.pos);
 */
export function insertParagraphAtGap(
  view: EditorView,
  insertPos: number,
): boolean {
  if (!view.editable) return false;

  const { state } = view;
  const paragraphType = state.schema.nodes.paragraph;
  if (!paragraphType) return false;

  const boundaries = collectBlockGapBoundaries(state.doc);
  if (!boundaries.some((boundary) => boundary.pos === insertPos)) {
    return false;
  }

  const tr = closeHistory(state.tr).insert(insertPos, paragraphType.create());
  tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
  view.dispatch(tr.scrollIntoView());
  view.focus();
  return true;
}

function getBlockVisualElement(
  view: EditorView,
  pos: number,
  nodeType: string,
): HTMLElement | null {
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  if (nodeType === "table") {
    return dom.querySelector<HTMLElement>(":scope > table") ?? dom;
  }
  if (nodeType === "codeBlock") {
    return dom.querySelector<HTMLElement>(":scope > pre") ?? dom;
  }
  return dom;
}

function readVerticalBox(element: HTMLElement | null): VerticalBlockBox | null {
  if (!element) return null;
  const rect = element.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) return null;
  return {
    top: rect.top,
    bottom: rect.bottom,
    height: rect.height,
  };
}

function isElementVisible(element: HTMLElement): boolean {
  if (element.hidden) return false;
  const style = getComputedStyle(element);
  if (style.display === "none" || style.visibility === "hidden") return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

function hasBlockingPopupOpen(root: HTMLElement): boolean {
  const candidates = root.querySelectorAll<HTMLElement>(
    BLOCKING_POPUP_SELECTOR,
  );
  for (const element of candidates) {
    if (isElementVisible(element)) return true;
  }
  return false;
}

function overlapsTableControls(
  root: HTMLElement,
  pillLeft: number,
  pillTop: number,
  pillWidth: number,
  pillHeight: number,
): boolean {
  const toolbars = root.querySelectorAll<HTMLElement>(".tiptap-table-controls");
  const pillRight = pillLeft + pillWidth;
  const pillBottom = pillTop + pillHeight;

  for (const toolbar of toolbars) {
    if (!isElementVisible(toolbar)) continue;
    const rect = toolbar.getBoundingClientRect();
    const overlapsX = rect.left - 6 < pillRight && rect.right + 6 > pillLeft;
    const overlapsY = rect.top - 4 < pillBottom && rect.bottom + 4 > pillTop;
    if (overlapsX && overlapsY) return true;
  }

  return false;
}

function getEditorClipRect(view: EditorView): FloatingContainerRect {
  const dialog = view.dom.closest("dialog");
  const containerRect = getFixedFloatingContainerRect(dialog);
  return getVisibleClipRect(view.dom, containerRect);
}

const docBoundariesCache = new WeakMap<ProseMirrorNode, BlockGapBoundary[]>();

function getCachedBlockGapBoundaries(
  doc: ProseMirrorNode,
): readonly BlockGapBoundary[] {
  let cached = docBoundariesCache.get(doc);
  if (!cached) {
    cached = collectBlockGapBoundaries(doc);
    docBoundariesCache.set(doc, cached);
  }
  return cached;
}

function measureVisibleGaps(
  view: EditorView,
  clipRect: FloatingContainerRect,
  boundaries: readonly BlockGapBoundary[] = getCachedBlockGapBoundaries(
    view.state.doc,
  ),
): MeasuredBlockGap[] {
  if (boundaries.length === 0) return [];

  const clipTop = clipRect.top;
  const clipBottom = clipRect.top + clipRect.height;
  const measured: MeasuredBlockGap[] = [];
  const boxCache = new Map<number, VerticalBlockBox | null>();

  const readCachedBox = (
    pos: number | null,
    type: string | null,
  ): VerticalBlockBox | null => {
    if (pos === null || type === null) return null;
    if (boxCache.has(pos)) return boxCache.get(pos) ?? null;
    const box = readVerticalBox(getBlockVisualElement(view, pos, type));
    boxCache.set(pos, box);
    return box;
  };

  for (const boundary of boundaries) {
    const prevBox = readCachedBox(boundary.prevPos, boundary.prevType);
    const nextBox = readCachedBox(boundary.nextPos, boundary.nextType);
    const gap = measureBlockGap(
      boundary,
      prevBox,
      nextBox,
      clipTop,
      clipBottom,
    );
    if (gap) measured.push(gap);
  }

  return measured;
}

function isDirectGapClickTarget(
  target: globalThis.EventTarget | null,
  editorDom: HTMLElement,
): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target === editorDom ||
    (target.classList.contains("tableWrapper") && editorDom.contains(target))
  );
}

export const BlockGapInserter = Extension.create<BlockGapInserterOptions>({
  name: "blockGapInserter",

  addOptions() {
    return {
      label: DEFAULT_INSERT_PARAGRAPH_LABEL,
    };
  },

  addProseMirrorPlugins() {
    const label = this.options.label || DEFAULT_INSERT_PARAGRAPH_LABEL;

    return [
      new Plugin({
        key: blockGapInserterKey,
        view(editorView) {
          const host = editorView.dom.parentElement;
          if (!host) return {};

          const hadHostClass = host.classList.contains("tiptap-gap-host");
          host.classList.add("tiptap-gap-host");

          const button = document.createElement("button");
          button.type = "button";
          button.tabIndex = -1;
          button.className = "tiptap-block-gap-inserter not-prose";
          button.dataset.visible = "false";
          button.dataset.pillAlign = "center";
          button.setAttribute("aria-label", label);
          button.setAttribute("aria-hidden", "true");
          button.title = label;

          const line = document.createElement("span");
          line.className = "tiptap-block-gap-line";
          line.setAttribute("aria-hidden", "true");
          button.appendChild(line);

          const pill = document.createElement("span");
          pill.className = "tiptap-block-gap-pill";
          pill.setAttribute("aria-hidden", "true");
          pill.innerHTML = ICON_PLUS;
          button.appendChild(pill);

          host.appendChild(button);

          // Listen on the enclosing compose body when present so hovering the
          // top padding directly above a leading block reveals the top line.
          const listenTarget =
            host.closest<HTMLElement>(".compose-body") ?? host;

          let activePos: number | null = null;
          let pressingButtonPos: number | null = null;
          let lastLayout: {
            pos: number;
            cssLeft: number;
            cssTop: number;
            barWidth: number;
            pillAlign: "center" | "start";
          } | null = null;
          let activeViewportBarRect: {
            left: number;
            right: number;
            top: number;
            bottom: number;
          } | null = null;
          let pendingTap: { x: number; y: number } | null = null;

          const hide = () => {
            if (
              activePos === null &&
              pressingButtonPos === null &&
              button.dataset.visible === "false"
            ) {
              return;
            }
            activePos = null;
            pressingButtonPos = null;
            lastLayout = null;
            activeViewportBarRect = null;
            button.dataset.visible = "false";
            button.dataset.pillAlign = "center";
            button.style.left = "";
            button.style.top = "";
            button.style.width = "";
            button.setAttribute("aria-hidden", "true");
          };

          const getPopupRoot = (): HTMLElement =>
            editorView.dom.closest<HTMLElement>("dialog") ?? document.body;

          const positionAndShow = (gap: MeasuredBlockGap) => {
            const hostRect = host.getBoundingClientRect();
            const editorRect = editorView.dom.getBoundingClientRect();
            const hostInnerWidth =
              host.clientWidth > 0
                ? host.clientWidth
                : Math.max(0, hostRect.width - host.clientLeft * 2);
            const barLeftViewport = Math.max(
              editorRect.left,
              hostRect.left + host.clientLeft,
            );
            const barRightViewport = Math.min(
              editorRect.right,
              hostRect.left + host.clientLeft + hostInnerWidth,
            );
            const barWidth = Math.max(0, barRightViewport - barLeftViewport);
            if (barWidth === 0) {
              hide();
              return;
            }

            const barTopViewport = gap.centerY - BAR_HEIGHT_PX / 2;
            const cssLeft =
              barLeftViewport -
              (hostRect.left + host.clientLeft) +
              host.scrollLeft;
            const cssTop =
              barTopViewport - (hostRect.top + host.clientTop) + host.scrollTop;

            const centerPillLeft =
              barLeftViewport + (barWidth - PILL_WIDTH_PX) / 2;
            const pillAlign: "center" | "start" = overlapsTableControls(
              getPopupRoot(),
              centerPillLeft,
              barTopViewport,
              PILL_WIDTH_PX,
              BAR_HEIGHT_PX,
            )
              ? "start"
              : "center";

            const unchanged =
              lastLayout !== null &&
              lastLayout.pos === gap.boundary.pos &&
              lastLayout.cssLeft === cssLeft &&
              lastLayout.cssTop === cssTop &&
              lastLayout.barWidth === barWidth &&
              lastLayout.pillAlign === pillAlign &&
              button.dataset.visible === "true";

            if (!unchanged) {
              button.style.left = `${cssLeft}px`;
              button.style.top = `${cssTop}px`;
              button.style.width = `${barWidth}px`;
              button.dataset.pillAlign = pillAlign;
              button.dataset.visible = "true";
              button.removeAttribute("aria-hidden");
              lastLayout = {
                pos: gap.boundary.pos,
                cssLeft,
                cssTop,
                barWidth,
                pillAlign,
              };
            }

            activePos = gap.boundary.pos;
            activeViewportBarRect = {
              left: barLeftViewport,
              right: barRightViewport,
              top: barTopViewport,
              bottom: barTopViewport + BAR_HEIGHT_PX,
            };
          };

          const onButtonPointerDown = (event: PointerEvent) => {
            if (event.button === 0 && activePos !== null) {
              pressingButtonPos = activePos;
            }
          };

          const onButtonMousedown = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
          };

          const onButtonClick = (event: MouseEvent) => {
            event.preventDefault();
            event.stopPropagation();
            const targetPos = pressingButtonPos ?? activePos;
            if (targetPos === null) return;
            hide();
            insertParagraphAtGap(editorView, targetPos);
          };

          const onWindowPointerEnd = (event: PointerEvent) => {
            if (pressingButtonPos === null) return;
            pressingButtonPos = null;
            if (
              event.type === "pointercancel" ||
              !(event.target instanceof Node && button.contains(event.target))
            ) {
              hide();
            }
          };

          const onPointerMove = (event: PointerEvent) => {
            // Touch taps don't hover; skip hover chrome for touch pointers.
            if (event.pointerType === "touch") return;
            if (!editorView.editable) {
              hide();
              return;
            }
            // Keep the active button alive while the user is mid-click on it
            // (a 1px trackpad jitter before pointerup fires buttons !== 0).
            // Self-heal if the OS stole focus and dropped pointerup.
            if (pressingButtonPos !== null) {
              if (event.buttons !== 0) return;
              pressingButtonPos = null;
            }
            // Suppress while dragging text selection or dragging nodes.
            if (event.buttons !== 0) {
              hide();
              return;
            }

            // O(1) fast path for plain-paragraph documents with zero gaps.
            const boundaries = getCachedBlockGapBoundaries(
              editorView.state.doc,
            );
            if (boundaries.length === 0) {
              hide();
              return;
            }

            const target = event.target;
            if (target instanceof globalThis.Element) {
              if (button.contains(target)) {
                return;
              }
              if (target.closest(FLOATING_UI_SELECTOR)) {
                hide();
                return;
              }
              if (
                !editorView.dom.contains(target) &&
                target.closest("input, textarea, select, button, a")
              ) {
                hide();
                return;
              }
            }

            if (hasBlockingPopupOpen(getPopupRoot())) {
              hide();
              return;
            }

            // Keep the currently visible bar stable while the pointer remains
            // inside its own hit rect (avoids edge flicker on tight top gaps).
            if (
              activeViewportBarRect &&
              activePos !== null &&
              event.clientX >= activeViewportBarRect.left &&
              event.clientX <= activeViewportBarRect.right &&
              event.clientY >= activeViewportBarRect.top &&
              event.clientY <= activeViewportBarRect.bottom
            ) {
              return;
            }

            const clipRect = getEditorClipRect(editorView);
            const editorRect = editorView.dom.getBoundingClientRect();
            const minX =
              Math.max(editorRect.left, clipRect.left) - HORIZONTAL_PADDING_PX;
            const maxX =
              Math.min(editorRect.right, clipRect.left + clipRect.width) +
              HORIZONTAL_PADDING_PX;
            if (event.clientX < minX || event.clientX > maxX) {
              hide();
              return;
            }

            const gaps = measureVisibleGaps(editorView, clipRect, boundaries);
            const matched = pickBlockGapAtY(gaps, event.clientY, "hover");
            if (!matched) {
              hide();
              return;
            }

            positionAndShow(matched);
          };

          const onPointerLeave = (event: PointerEvent) => {
            if (pressingButtonPos !== null) return;
            const related = event.relatedTarget;
            if (related instanceof Node && button.contains(related)) return;
            hide();
          };

          const onEditorPointerDown = (event: PointerEvent) => {
            if (event.target instanceof Node && button.contains(event.target)) {
              return;
            }
            hide();

            const boundaries = getCachedBlockGapBoundaries(
              editorView.state.doc,
            );
            if (
              !editorView.editable ||
              event.button > 0 ||
              boundaries.length === 0 ||
              !isDirectGapClickTarget(event.target, editorView.dom) ||
              hasBlockingPopupOpen(getPopupRoot())
            ) {
              pendingTap = null;
              return;
            }

            pendingTap = { x: event.clientX, y: event.clientY };
          };

          const onEditorClick = (event: MouseEvent) => {
            const start = pendingTap;
            pendingTap = null;
            if (!start || !editorView.editable) return;
            const boundaries = getCachedBlockGapBoundaries(
              editorView.state.doc,
            );
            if (
              boundaries.length === 0 ||
              !isDirectGapClickTarget(event.target, editorView.dom) ||
              hasBlockingPopupOpen(getPopupRoot())
            ) {
              return;
            }

            const moved = Math.hypot(
              event.clientX - start.x,
              event.clientY - start.y,
            );
            if (moved > DIRECT_TAP_MAX_MOVE_PX) return;

            const clipRect = getEditorClipRect(editorView);
            const gaps = measureVisibleGaps(editorView, clipRect, boundaries);
            const matched = pickBlockGapAtY(gaps, event.clientY, "direct");
            if (!matched) return;

            event.preventDefault();
            insertParagraphAtGap(editorView, matched.boundary.pos);
          };

          const onEditorKeydown = (event: KeyboardEvent) => {
            // Hide stale hover chrome once the author resumes typing or hits Escape.
            if (event.key === "Escape" || !event.isComposing) {
              hide();
            }
          };

          const onScrollOrDrag = () => {
            hide();
          };

          button.addEventListener("pointerdown", onButtonPointerDown);
          button.addEventListener("mousedown", onButtonMousedown);
          button.addEventListener("click", onButtonClick);
          listenTarget.addEventListener("pointermove", onPointerMove);
          listenTarget.addEventListener("pointerleave", onPointerLeave);
          editorView.dom.addEventListener("pointerdown", onEditorPointerDown);
          editorView.dom.addEventListener("click", onEditorClick);
          editorView.dom.addEventListener("keydown", onEditorKeydown);
          editorView.dom.addEventListener("dragstart", onScrollOrDrag);
          editorView.dom.addEventListener("dragenter", onScrollOrDrag);
          window.addEventListener("pointerup", onWindowPointerEnd);
          window.addEventListener("pointercancel", onWindowPointerEnd);
          window.addEventListener("scroll", onScrollOrDrag, true);
          window.addEventListener("resize", onScrollOrDrag);

          return {
            update(view, prevState) {
              if (
                !view.editable ||
                !view.state.doc.eq(prevState.doc) ||
                !view.state.selection.empty
              ) {
                hide();
              }
            },
            destroy() {
              button.removeEventListener("pointerdown", onButtonPointerDown);
              button.removeEventListener("mousedown", onButtonMousedown);
              button.removeEventListener("click", onButtonClick);
              listenTarget.removeEventListener("pointermove", onPointerMove);
              listenTarget.removeEventListener("pointerleave", onPointerLeave);
              editorView.dom.removeEventListener(
                "pointerdown",
                onEditorPointerDown,
              );
              editorView.dom.removeEventListener("click", onEditorClick);
              editorView.dom.removeEventListener("keydown", onEditorKeydown);
              editorView.dom.removeEventListener("dragstart", onScrollOrDrag);
              editorView.dom.removeEventListener("dragenter", onScrollOrDrag);
              window.removeEventListener("pointerup", onWindowPointerEnd);
              window.removeEventListener("pointercancel", onWindowPointerEnd);
              window.removeEventListener("scroll", onScrollOrDrag, true);
              window.removeEventListener("resize", onScrollOrDrag);
              button.remove();
              if (!hadHostClass) {
                host.classList.remove("tiptap-gap-host");
              }
            },
          };
        },
      }),
    ];
  },
});
