/**
 * Tiptap Extension Configuration
 *
 * Shared extension set for all Tiptap editor instances (compose + post form).
 */

import { Extension, type Extensions } from "@tiptap/core";
import Placeholder from "@tiptap/extension-placeholder";
import { Markdown } from "@tiptap/markdown";
import { SlashCommands } from "./slash-commands.js";
import { PasteMedia } from "./paste-media.js";
import type { PasteMediaOptions } from "./paste-media.js";
import { BubbleMenu } from "./bubble-menu.js";
import { LinkToolbar } from "./link-toolbar.js";
import { CodeBlockIndent } from "./tab-indent.js";
import { StructuralKeymap } from "./structural-keymap.js";
import { ContinuousLists } from "./continuous-lists.js";
import { LinkInputRules } from "./link-input-rules.js";
import { InsertParagraphAround } from "./insert-paragraph-around.js";
import { BlockGapInserter } from "./block-gap-inserter.js";
import { Footnotes } from "./footnotes.js";
import type { FormattingToolbarMode } from "./toolbar-mode.js";
import { ImageNode, type ImageNodeLabels } from "./image-node.js";
import {
  EditorCodeBlock,
  type CodeBlockNodeLabels,
} from "./code-block-node.js";
import { MoreBreak } from "./more-break.js";
import { EmbedNode } from "./embed-node.js";
import {
  DetailsCalloutEditing,
  EditorCallout,
  EditorDetails,
} from "./details-callout-node.js";
import {
  DEFAULT_DETAILS_CALLOUT_LABELS,
  type DetailsCalloutLabels,
} from "../../lib/details-callout.js";
import { HtmlBlockNode } from "./html-block-node.js";
import { EmbedPaste } from "./embed-paste.js";
import { RehostImages } from "./rehost-images.js";
import type { RehostImagesOptions } from "./rehost-images.js";
import { MarkdownClipboard } from "./markdown-clipboard.js";
import { ImageInputRules } from "./image-input-rules.js";
import { TableControls } from "./table-controls.js";
import type { TableControlLabels } from "./table-control-labels.js";
import {
  MARKDOWN_MARKED_OPTIONS,
  createMarkdownContentExtensions,
} from "../../lib/markdown-manager.js";

export interface EditorExtensionOptions {
  placeholder?: string;
  toolbarMode?: FormattingToolbarMode;
  highlightLabel?: string;
  insertParagraphLabel?: string;
  pasteMedia?: PasteMediaOptions;
  rehostImages?: RehostImagesOptions;
  imageNodeLabels?: Partial<ImageNodeLabels>;
  codeBlockLabels?: Partial<CodeBlockNodeLabels>;
  tableControlLabels?: TableControlLabels;
  detailsCalloutLabels?: Partial<DetailsCalloutLabels>;
}

/** The section and callout nodes with their controls, in one language. */
function detailsCalloutNodes(labels?: Partial<DetailsCalloutLabels>) {
  const options = { labels: { ...DEFAULT_DETAILS_CALLOUT_LABELS, ...labels } };
  return {
    detailsExtension: EditorDetails.configure(options),
    calloutExtension: EditorCallout.configure(options),
  };
}

/**
 * Creates the standard Tiptap extension array.
 *
 * @param options - Configuration for extensions
 * @returns Configured extension array
 */
/**
 * Prevent TipTap's HardBreak extension from consuming Mod-Enter so the
 * keystroke bubbles up to the compose dialog's keydown handler for submit.
 * Returning `true` at a higher priority tells ProseMirror "handled — skip
 * remaining keymaps" without inserting a hard break. The DOM event still
 * bubbles, so the compose dialog receives it. Shift-Enter continues to
 * insert a hard break as usual.
 */
const ReclaimModEnter = Extension.create({
  name: "reclaimModEnter",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      "Mod-Enter": () => true,
    };
  },
});

/**
 * Creates a minimal extension set for settings editors (site description, footer).
 * Includes markdown parsing/rendering, basic formatting, links, and clipboard support.
 * Omits: slash commands, paste media, footnotes, image uploads.
 */
export function createSettingsEditorExtensions(
  options: Pick<EditorExtensionOptions, "placeholder"> = {},
): Extensions {
  return [
    ...createMarkdownContentExtensions(detailsCalloutNodes()),
    Markdown.configure({
      markedOptions: MARKDOWN_MARKED_OPTIONS,
    }),
    Placeholder.configure({
      placeholder: options.placeholder ?? "",
    }),
    ReclaimModEnter,
    LinkInputRules,
    MarkdownClipboard,
    InsertParagraphAround,
    BlockGapInserter,
    DetailsCalloutEditing,
    StructuralKeymap,
    ContinuousLists,
    BubbleMenu.configure({
      toolbarMode: "compose",
    }),
    LinkToolbar,
  ];
}

export function createEditorExtensions(
  options: EditorExtensionOptions = {},
): Extensions {
  return [
    ...createMarkdownContentExtensions({
      codeBlockExtension: options.codeBlockLabels
        ? EditorCodeBlock.configure({
            labels: {
              ...EditorCodeBlock.options.labels,
              ...options.codeBlockLabels,
            },
          })
        : EditorCodeBlock,
      imageExtension: ImageNode.configure({
        labels: options.imageNodeLabels,
      }),
      moreBreakExtension: MoreBreak,
      embedExtension: EmbedNode,
      htmlBlockExtension: HtmlBlockNode,
      ...detailsCalloutNodes(options.detailsCalloutLabels),
    }),
    ReclaimModEnter,
    Markdown.configure({
      markedOptions: MARKDOWN_MARKED_OPTIONS,
    }),
    Placeholder.configure({
      placeholder: options.placeholder ?? "Write something…",
    }),
    Footnotes,
    ImageInputRules,
    LinkInputRules,
    MarkdownClipboard,
    SlashCommands,
    ...(options.tableControlLabels
      ? [TableControls.configure({ labels: options.tableControlLabels })]
      : []),
    EmbedPaste,
    PasteMedia.configure(options.pasteMedia ?? {}),
    RehostImages.configure(options.rehostImages ?? {}),
    BubbleMenu.configure({
      toolbarMode: options.toolbarMode ?? "default",
      ...(options.highlightLabel
        ? { highlightLabel: options.highlightLabel }
        : {}),
    }),
    LinkToolbar,
    InsertParagraphAround,
    BlockGapInserter.configure(
      options.insertParagraphLabel
        ? { label: options.insertParagraphLabel }
        : {},
    ),
    DetailsCalloutEditing,
    StructuralKeymap,
    ContinuousLists,
    CodeBlockIndent,
  ];
}
