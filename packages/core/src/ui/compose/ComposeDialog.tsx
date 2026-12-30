/**
 * Compose Dialog
 *
 * Full-screen compose dialog for quick post creation.
 * Rendered server-side as part of SiteLayout for authenticated users.
 *
 * The Lit Web Component <jant-compose-dialog> handles all form state
 * and rendering. Server provides labels and collections as JSON attributes.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { MAX_THREAD_POSTS, type Collection } from "../../types.js";
import { useLingui } from "../../i18n/context.js";
import { getCollectionFormLabels } from "../shared/collection-management-labels.js";
import type {
  ComposeLabels,
  ComposeLanguage,
} from "../../client/components/compose-types.js";

export interface ComposeDialogProps {
  collections?: Collection[];
  uploadMaxFileSize?: number;
  slashCommandDiscovered?: boolean;
  /**
   * Languages the site publishes. Empty on a single-language site, and the
   * composer then shows no language UI at all — an author who never turned
   * multilingual content on should not meet it.
   */
  languages?: ComposeLanguage[];
  /**
   * Content language of the page the composer opens from. A post left on
   * automatic publishes in this language until detection reads the writing as
   * another one, which the composer says on the button beside Post.
   */
  contextLanguage?: string | null;
}

export interface ComposeFormProps extends ComposeDialogProps {
  pageMode?: boolean;
  closeHref?: string;
  autoRestoreDraft?: boolean;
}

export const ComposeForm: FC<ComposeFormProps> = ({
  collections,
  uploadMaxFileSize,
  slashCommandDiscovered = false,
  languages,
  contextLanguage,
  pageMode = false,
  closeHref,
  autoRestoreDraft = false,
}) => {
  const { i18n } = useLingui();

  const labelsObject = {
    cancel: i18n._(
      msg({
        message: "Cancel",
        comment:
          "@context: Back out of the attached-text sub-editor, paired with Done. Leaving the composer itself says Close instead — it may keep the work as a draft, so nothing is being cancelled.",
      }),
    ),
    close: i18n._(
      msg({
        message: "Close",
        comment:
          "@context: Leaves the composer — the × on a single post, and the button in a thread. Prompts to save a draft first if there is unsaved work.",
      }),
    ),
    imageNotRehosted: i18n._(
      msg({
        message:
          "An image couldn't be saved to your library — its original link was kept.",
        comment:
          "@context: Toast when a single pasted remote image couldn't be rehosted (e.g. blocked by the source's hotlink protection)",
      }),
    ),
    imagesNotRehosted: i18n._(
      msg({
        message:
          "{count} images couldn't be saved to your library — their original links were kept.",
        comment:
          "@context: Toast when several pasted remote images couldn't be rehosted; {count} is the number of images",
      }),
    ),
    brokenImageUnavailable: i18n._(
      msg({
        message: "Image unavailable",
        comment:
          "@context: Inline editor placeholder title shown when an image cannot load",
      }),
    ),
    brokenImageDelete: i18n._(
      msg({
        message: "Delete image",
        comment:
          "@context: Inline editor button label for removing a broken image",
      }),
    ),
    brokenImageReplace: i18n._(
      msg({
        message: "Replace image",
        comment:
          "@context: Inline editor button label for replacing a broken image",
      }),
    ),
    brokenImageOpen: i18n._(
      msg({
        message: "Open image URL",
        comment:
          "@context: Inline editor button label for opening the original URL of a broken image",
      }),
    ),
    note: i18n._(
      msg({
        message: "Note",
        comment: "@context: Compose format tab",
      }),
    ),
    link: i18n._(
      msg({
        message: "Link",
        comment: "@context: Compose format tab",
      }),
    ),
    quote: i18n._(
      msg({
        message: "Quote",
        comment: "@context: Compose format tab",
      }),
    ),
    saveDraft: i18n._(
      msg({
        message: "Save as Draft",
        comment: "@context: Header draft button tooltip",
      }),
    ),
    saveAsDraft: i18n._(
      msg({
        message: "Save as draft",
        comment: "@context: More menu - save draft",
      }),
    ),
    discard: i18n._(
      msg({
        message: "Discard",
        comment: "@context: More menu - discard post",
      }),
    ),
    titlePlaceholder: i18n._(
      msg({
        message: "Untitled",
        comment:
          "@context: Compose note title placeholder. States what the note is while the field is empty rather than asking for a title — untitled notes are a normal kind of note here, and Archive files them under this same word.",
      }),
    ),
    bodyPlaceholder: i18n._(
      msg({
        message: "What's on your mind...",
        comment: "@context: Compose body placeholder",
      }),
    ),
    urlPlaceholder: i18n._(
      msg({
        message: "Paste a URL...",
        comment: "@context: Compose link URL placeholder",
      }),
    ),
    urlInvalid: i18n._(
      msg({
        message:
          "Enter a valid URL starting with http://, https://, or mailto:.",
        comment: "@context: Compose URL field error message",
      }),
    ),
    linkUrlRequired: i18n._(
      msg({
        message: "Add a URL before posting this link.",
        comment: "@context: Compose link URL required error",
      }),
    ),
    linkTitleRequired: i18n._(
      msg({
        message: "Add a title before posting this link.",
        comment: "@context: Compose link title required error",
      }),
    ),
    linkTitlePlaceholder: i18n._(
      msg({
        message: "Give it a title...",
        comment: "@context: Compose link title placeholder",
      }),
    ),
    thoughtsPlaceholder: i18n._(
      msg({
        message: "Your thoughts (optional)",
        comment: "@context: Compose thoughts placeholder",
      }),
    ),
    quotePlaceholder: i18n._(
      msg({
        message: "Type the quote...",
        comment: "@context: Compose quote text placeholder",
      }),
    ),
    authorPlaceholder: i18n._(
      msg({
        message: "Author (optional)",
        comment: "@context: Compose quote author placeholder",
      }),
    ),
    sourcePlaceholder: i18n._(
      msg({
        message: "Source link (optional)",
        comment: "@context: Compose quote source link placeholder",
      }),
    ),
    attachedText: i18n._(
      msg({
        message: "Text attachment",
        comment: "@context: Attached text panel title",
      }),
    ),
    attachedTextPlaceholder: i18n._(
      msg({
        message:
          "Paste a long article, AI response, or any text...\n\nMarkdown formatting will be preserved.",
        comment: "@context: Attached text placeholder",
      }),
    ),
    attachedTextHint: i18n._(
      msg({
        message: "Supplementary content attached to your post",
        comment: "@context: Attached text panel hint",
      }),
    ),
    done: i18n._(
      msg({
        message: "Done",
        comment: "@context: Close attached text panel",
      }),
    ),
    media: i18n._(
      msg({
        message: "Media",
        comment: "@context: Compose toolbar - media tooltip",
      }),
    ),
    rate: i18n._(
      msg({
        message: "Rate",
        comment: "@context: Compose toolbar - rate tooltip",
      }),
    ),
    emoji: i18n._(
      msg({
        message: "Emoji",
        comment: "@context: Compose toolbar - emoji picker tooltip",
      }),
    ),
    title: i18n._(
      msg({
        message: "Title",
        comment: "@context: Compose toolbar - show or hide the title field",
      }),
    ),
    fullscreen: i18n._(
      msg({
        message: "Fullscreen",
        comment: "@context: Compose dialog - open fullscreen editor",
      }),
    ),
    exitFullscreen: i18n._(
      msg({
        message: "Exit fullscreen",
        comment:
          "@context: Compose fullscreen - button tooltip to collapse back to normal editor",
      }),
    ),
    collection: i18n._(
      msg({
        message: "Collection",
        comment: "@context: Compose collection selector trigger label",
      }),
    ),
    searchCollections: i18n._(
      msg({
        message: "Search...",
        comment: "@context: Compose collection combobox search placeholder",
      }),
    ),
    noCollections: i18n._(
      msg({
        message: "No collections match that search. Try a different name.",
        comment:
          "@context: Compose collection combobox empty state when search has no results",
      }),
    ),
    emptyCollections: i18n._(
      msg({
        message: "Create a collection to get started.",
        comment:
          "@context: Compose collection combobox empty state when no collections exist",
      }),
    ),
    post: i18n._(
      msg({
        message: "Post",
        comment: "@context: Compose button - publish post",
      }),
    ),
    addAlt: i18n._(
      msg({
        message: "+ ALT",
        comment: "@context: Add alt text label under attachment thumbnail",
      }),
    ),
    addAltTitle: i18n._(
      msg({
        message: "Add alt text",
        comment: "@context: Alt text panel title",
      }),
    ),
    altPlaceholder: i18n._(
      msg({
        message: "Describe this for people with visual impairments...",
        comment: "@context: Alt text textarea placeholder",
      }),
    ),
    altHint: i18n._(
      msg({
        message: "Helps screen readers describe the image",
        comment: "@context: Hint text in alt text panel",
      }),
    ),
    addMore: i18n._(
      msg({
        message: "Add",
        comment: "@context: Add more attachments button",
      }),
    ),
    removeAttachment: i18n._(
      msg({
        message: "Remove attachment",
        comment: "@context: Button to remove an uploaded attachment in compose",
      }),
    ),
    moveAttachmentEarlier: i18n._(
      msg({
        message: "Move attachment earlier",
        comment:
          "@context: Button that moves an attachment one place toward the start in compose",
      }),
    ),
    moveAttachmentLater: i18n._(
      msg({
        message: "Move attachment later",
        comment:
          "@context: Button that moves an attachment one place toward the end in compose",
      }),
    ),
    uploading: i18n._(
      msg({
        message: "Uploading...",
        comment: "@context: Toast shown during background upload",
      }),
    ),
    publishing: i18n._(
      msg({
        message: "Publishing...",
        comment: "@context: Toast shown while a post is being published",
      }),
    ),
    saving: i18n._(
      msg({
        message: "Saving...",
        comment:
          "@context: Toast shown while a draft or an edited post is being saved",
      }),
    ),
    loadingPost: i18n._(
      msg({
        message: "Loading post...",
        comment: "@context: Status text while opening the post editor",
      }),
    ),
    loadPostFailed: i18n._(
      msg({
        message: "Couldn't load this post. Try again.",
        comment: "@context: Toast shown when edit mode fails to load a post",
      }),
    ),
    published: i18n._(
      msg({
        message: "Published!",
        comment: "@context: Toast shown after successful deferred publish",
      }),
    ),
    view: i18n._(
      msg({
        message: "View",
        comment: "@context: Toast action button to view the published post",
      }),
    ),
    retryAll: i18n._(
      msg({
        message: "Tap to retry",
        comment:
          "@context: Label on failed upload overlay button, tells user tapping retries the upload",
      }),
    ),
    editPost: i18n._(
      msg({
        message: "Edit post",
        comment: "@context: Compose dialog header title in edit mode",
      }),
    ),
    update: i18n._(
      msg({
        message: "Done",
        comment: "@context: Compose button - update existing post",
      }),
    ),
    confirmCloseTitle: i18n._(
      msg({
        message: "Save to drafts?",
        comment: "@context: Confirm close action sheet title",
      }),
    ),
    confirmCloseSubtitle: i18n._(
      msg({
        message: "Save to drafts to edit and post at a later time.",
        comment: "@context: Confirm close action sheet subtitle",
      }),
    ),
    confirmCloseSave: i18n._(
      msg({
        message: "Save",
        comment: "@context: Confirm close action sheet - save draft button",
      }),
    ),
    confirmCloseCancel: i18n._(
      msg({
        message: "Keep editing",
        comment:
          "@context: Confirm close action sheet - dismiss the sheet and return to the editor. Says what it does rather than 'Cancel', which the composer already spends on leaving.",
      }),
    ),
    confirmCloseDiscard: i18n._(
      msg({
        message: "Don't save",
        comment: "@context: Confirm close action sheet - discard button",
      }),
    ),
    confirmAttachedTitle: i18n._(
      msg({
        message: "Save text attachment?",
        comment:
          "@context: Confirm action sheet title when closing text attachment editor",
      }),
    ),
    confirmAttachedSubtitle: i18n._(
      msg({
        message:
          "Save these changes to the text attachment, discard them, or keep editing.",
        comment:
          "@context: Confirm action sheet subtitle when closing text attachment editor",
      }),
    ),
    confirmAttachedSave: i18n._(
      msg({
        message: "Save",
        comment:
          "@context: Confirm action sheet - save text attachment changes button",
      }),
    ),
    confirmAttachedDiscard: i18n._(
      msg({
        message: "Don't save",
        comment:
          "@context: Confirm action sheet - discard text attachment changes button",
      }),
    ),
    confirmEditTitle: i18n._(
      msg({
        message: "You have unsaved changes",
        comment:
          "@context: Confirm close action sheet title when editing a published post",
      }),
    ),
    confirmEditSubtitle: i18n._(
      msg({
        message: "Do you want to publish your changes or discard them?",
        comment:
          "@context: Confirm close action sheet subtitle when editing a published post",
      }),
    ),
    confirmEditPublish: i18n._(
      msg({
        message: "Publish",
        comment:
          "@context: Confirm close action sheet - publish update button for editing published post",
      }),
    ),
    confirmEditDiscard: i18n._(
      msg({
        message: "Discard",
        comment:
          "@context: Confirm close action sheet - discard changes button for editing published post",
      }),
    ),
    confirmFailedFilesTitle: i18n._(
      msg({
        message: "Some files didn't upload",
        comment:
          "@context: Confirm action sheet title when publishing a post with files that failed to upload",
      }),
    ),
    confirmFailedFilesSubtitle: i18n._(
      msg({
        message: "Retry or remove them, or publish without them.",
        comment:
          "@context: Confirm action sheet subtitle when publishing a post with files that failed to upload",
      }),
    ),
    confirmFailedFilesEmpty: i18n._(
      msg({
        message:
          "The post would be empty without them. Retry the files, or add something else.",
        comment:
          "@context: Confirm action sheet subtitle when the files that failed to upload are all there is in a post; it can't be published without them",
      }),
    ),
    confirmFailedFilesPublish: i18n._(
      msg({
        message: "Publish without them",
        comment:
          "@context: Confirm action sheet - publish the post and leave out the files that failed to upload",
      }),
    ),
    confirmFailedFilesDraftSubtitle: i18n._(
      msg({
        message: "Retry or remove them, or save without them.",
        comment:
          "@context: Confirm action sheet subtitle when saving a draft with files that failed to upload",
      }),
    ),
    confirmFailedFilesDraftEmpty: i18n._(
      msg({
        message:
          "The draft would be empty without them. Retry the files, or add something else.",
        comment:
          "@context: Confirm action sheet subtitle when the files that failed to upload are all there is in a draft; it can't be saved without them",
      }),
    ),
    confirmFailedFilesSave: i18n._(
      msg({
        message: "Save without them",
        comment:
          "@context: Confirm action sheet - save the draft and leave out the files that failed to upload",
      }),
    ),
    discardChangesConfirm: i18n._(
      msg({
        message: "Discard changes?",
        comment:
          "@context: Confirm dialog shown before discarding attached text edits",
      }),
    ),
    drafts: i18n._(
      msg({
        message: "Drafts",
        comment: "@context: Drafts panel title",
      }),
    ),
    draftsEmpty: i18n._(
      msg({
        message: "No drafts yet. Save a draft to find it here.",
        comment: "@context: Drafts panel empty state",
      }),
    ),
    previewDraft: i18n._(
      msg({
        message: "Preview",
        comment: "@context: Draft item action that opens its rendered preview",
      }),
    ),
    draftActions: i18n._(
      msg({
        message: "Draft actions",
        comment:
          "@context: Accessible label for a draft item's more-actions button",
      }),
    ),
    deleteDraft: i18n._(
      msg({
        message: "Delete Draft",
        comment: "@context: Draft item action",
      }),
    ),
    draftDeleted: i18n._(
      msg({
        message: "Draft deleted.",
        comment: "@context: Toast after draft deletion",
      }),
    ),
    publishFailedDraft: i18n._(
      msg({
        message: "Couldn't publish. Saved as draft.",
        comment:
          "@context: Toast when publish fails and post is auto-saved as draft",
      }),
    ),
    publishFailed: i18n._(
      msg({
        message: "Couldn't publish. Try again.",
        comment:
          "@context: Toast when publish fails and the server gave no reason",
      }),
    ),
    publishFailedOffline: i18n._(
      msg({
        message: "Couldn't reach the server. Try again.",
        comment:
          "@context: Toast when a publish request never reached the server",
      }),
    ),
    uploadFailedDraft: i18n._(
      msg({
        message: "Some uploads failed. Saved as draft.",
        comment:
          "@context: Toast when uploads fail and post is auto-saved as draft",
      }),
    ),
    uploadFailedTextSaved: i18n._(
      msg({
        message:
          "Some files didn't upload. Your text is saved. Retry the files, or remove them.",
        comment:
          "@context: Toast when an edited post's text was saved and some of its files failed to upload; the composer reopens with a Retry button on them",
      }),
    ),
    draftSaved: i18n._(
      msg({
        message: "Draft saved.",
        comment: "@context: Toast after saving a draft post",
      }),
    ),
    postUpdated: i18n._(
      msg({
        message: "Post updated.",
        comment: "@context: Toast after saving changes to a published post",
      }),
    ),
    reply: i18n._(
      msg({
        message: "Reply",
        comment: "@context: Compose button - reply to post",
      }),
    ),
    quietReplyLabel: i18n._(
      msg({
        message: "Reply quietly",
        comment:
          "@context: Compose publish settings switch label — reply without bumping thread to top of timeline",
      }),
    ),
    quietReplyHint: i18n._(
      msg({
        message: "Won't move the thread to the top of latest.",
        comment:
          "@context: Compose publish settings hint for quiet reply switch",
      }),
    ),
    threadLimitReached: i18n._(
      msg({
        message: "Threads can include up to {count} posts.",
        comment:
          "@context: Toast shown when compose reaches the maximum allowed thread length",
      }),
      { count: MAX_THREAD_POSTS },
    ),
    publishHideFromLatest: i18n._(
      msg({
        message: "Hide from Latest",
        comment:
          "@context: Compose dropdown option for hiding a post from the Latest view",
      }),
    ),
    publishPrivate: i18n._(
      msg({
        message: "Post as Private",
        comment:
          "@context: Compose dropdown option - publish post visible only when logged in",
      }),
    ),
    publishSettings: i18n._(
      msg({
        message: "Publish settings",
        comment: "@context: Compose publish settings panel title",
      }),
    ),
    publishVisibilityLabel: i18n._(
      msg({
        message: "Visibility",
        comment: "@context: Compose publish settings section label",
      }),
    ),
    publishVisibilityPublic: i18n._(
      msg({
        message: "Public",
        comment: "@context: Compose publish settings visibility option",
      }),
    ),
    publishVisibilityPublicHint: i18n._(
      msg({
        message: "Appears in Latest.",
        comment:
          "@context: Compose publish settings help text for public visibility",
      }),
    ),
    publishVisibilityHiddenFromLatest: i18n._(
      msg({
        message: "Hidden from Latest",
        comment: "@context: Compose publish settings visibility option",
      }),
    ),
    publishVisibilityHiddenFromLatestHint: i18n._(
      msg({
        message:
          "Doesn't appear in Latest. Still appears in the archive, search, and collections.",
        comment:
          "@context: Compose publish settings help text for posts hidden from Latest",
      }),
    ),
    publishVisibilityUnlisted: i18n._(
      msg({
        message: "Unlisted",
        comment: "@context: Compose publish settings visibility option",
      }),
    ),
    publishVisibilityUnlistedHint: i18n._(
      msg({
        message: "Not listed anywhere. Only people with the link can see it.",
        comment:
          "@context: Compose publish settings help text for unlisted visibility",
      }),
    ),
    publishVisibilityPrivate: i18n._(
      msg({
        message: "Private",
        comment: "@context: Compose publish settings visibility option",
      }),
    ),
    publishVisibilityPrivateHint: i18n._(
      msg({
        message: "Only visible when signed in.",
        comment:
          "@context: Compose publish settings help text for private visibility",
      }),
    ),
    publishDateLabel: i18n._(
      msg({
        message: "Published on",
        comment:
          "@context: Compose publish settings publish date section label",
      }),
    ),
    publishDateHint: i18n._(
      msg({
        message:
          "Leave blank to publish now. Use an earlier date when importing older posts.",
        comment:
          "@context: Compose publish settings help text for publish date",
      }),
    ),
    publishDateReset: i18n._(
      msg({
        message: "Use current date",
        comment:
          "@context: Compose publish settings action to reset the publish date to the current date",
      }),
    ),
    publishDateInvalid: i18n._(
      msg({
        message: "Enter a valid date.",
        comment:
          "@context: Compose publish settings validation error for an invalid publish date",
      }),
    ),
    publishDateFutureError: i18n._(
      msg({
        message:
          "Choose today or an earlier date, or leave it blank to publish now.",
        comment:
          "@context: Compose publish settings validation error when a future publish date is selected",
      }),
    ),
    publishDateSummaryNow: i18n._(
      msg({
        message: "Now",
        comment:
          "@context: Value shown on a post's date control when it will publish at the current time",
      }),
    ),
    publishDateSummaryAction: i18n._(
      msg({
        message: "Edit publish date",
        comment:
          "@context: Compose action to reopen the publish date field from the action row summary",
      }),
    ),
    publishSlugLabel: i18n._(
      msg({
        message: "Custom link",
        comment: "@context: Compose publish settings slug section label",
      }),
    ),
    publishSlugPlaceholder: i18n._(
      msg({
        message: "your-post-link",
        comment: "@context: Compose publish settings slug input placeholder",
      }),
    ),
    publishSlugHint: i18n._(
      msg({
        message: "Leave blank to generate one automatically.",
        comment: "@context: Compose publish settings slug help text",
      }),
    ),
    publishSlugAuto: i18n._(
      msg({
        message: "Generate automatically",
        comment:
          "@context: Compose publish settings slug summary when no custom slug is set",
      }),
    ),
    publishSlugSummaryAuto: i18n._(
      msg({
        message: "/…",
        comment:
          "@context: Value shown on a post's permalink control when the link is generated automatically — a stand-in for the path the server will assign. Sits next to real permalinks rendered as /my-post, so keep the leading slash",
      }),
    ),
    publishSlugSummaryAction: i18n._(
      msg({
        message: "Edit custom link",
        comment:
          "@context: Compose action to reopen the custom link field from the action row summary",
      }),
    ),
    publishSlugReset: i18n._(
      msg({
        message: "Reset link",
        comment:
          "@context: Compose custom slug action that clears the manual slug and falls back to automatic generation",
      }),
    ),
    publishSlugSuggested: i18n._(
      msg({
        message: "Suggested link",
        comment:
          "@context: Compose custom slug helper label for the suggested slug",
      }),
    ),
    publishSlugGenerating: i18n._(
      msg({
        message: "Generating a link...",
        comment:
          "@context: Compose custom slug helper while generating a suggested slug",
      }),
    ),
    publishSlugChecking: i18n._(
      msg({
        message: "Checking link...",
        comment:
          "@context: Compose custom slug helper while checking whether a manual slug is available",
      }),
    ),
    publishSlugTaken: i18n._(
      msg({
        message: "This link is already in use. Choose something else.",
        comment:
          "@context: Compose custom slug validation error when the entered slug is already taken",
      }),
    ),
    publishSlugInvalid: i18n._(
      msg({
        message: "Use lowercase letters, numbers, and hyphens only.",
        comment:
          "@context: Compose custom slug validation error for invalid characters",
      }),
    ),
    publishSlugReserved: i18n._(
      msg({
        message: "This link is reserved. Choose something else.",
        comment:
          "@context: Compose custom slug validation error for reserved paths",
      }),
    ),
    postHiddenFromLatest: i18n._(
      msg({
        message: "Post hidden",
        comment:
          "@context: Compose publish button for posts hidden from Latest",
      }),
    ),
    postUnlisted: i18n._(
      msg({
        message: "Post unlisted",
        comment: "@context: Compose publish button for unlisted visibility",
      }),
    ),
    postPrivately: i18n._(
      msg({
        message: "Post privately",
        comment: "@context: Compose publish button for private visibility",
      }),
    ),
    showMore: i18n._(
      msg({
        message: "Show more",
        comment: "@context: Expand reply context",
      }),
    ),
    showLess: i18n._(
      msg({
        message: "Show less",
        comment: "@context: Collapse reply context",
      }),
    ),
    addCollection: i18n._(
      msg({
        message: "Add Collection",
        comment: "@context: Action to create a new collection from compose",
      }),
    ),
    collectionCountLabel: i18n._(
      msg({
        message: "%name% + %count% more",
        comment:
          "@context: Compose collection trigger label when multiple collections selected. %name% is the first collection name, %count% is how many more",
      }),
    ),
    draftRestored: i18n._(
      msg({
        message: "Draft restored.",
        comment:
          "@context: Toast shown when a local draft is restored on compose open",
      }),
    ),
    draftFilesMissing: i18n._(
      msg({
        message: "Some files didn't finish uploading. Add them again.",
        comment:
          "@context: Toast shown when a restored draft had files that were still uploading when the page closed",
      }),
    ),
    draftStoreFailed: i18n._(
      msg({
        message: "This browser can't keep a local copy. Save as a draft.",
        comment:
          "@context: Toast shown when the composer cannot write its local draft to browser storage",
      }),
    ),
    editing: i18n._(
      msg({
        message: "Editing",
        comment:
          "@context: Marker above the composer when changing a post that is already published",
      }),
    ),
    composeDialogLabel: i18n._(
      msg({
        message: "Compose",
        comment: "@context: Accessible name for the compose dialog",
      }),
    ),
    slashHint: i18n._(
      msg({
        message: "Type / for commands",
        comment:
          "@context: First-use hint shown over the compose editor to surface the slash command menu",
      }),
    ),
    highlight: i18n._(
      msg({
        message: "Highlight",
        comment: "@context: Selection toolbar button that highlights text",
      }),
    ),
    insertParagraph: i18n._(
      msg({
        message: "Insert paragraph",
        comment:
          "@context: Accessible label and tooltip for the hover button that inserts a paragraph between adjacent editor blocks",
      }),
    ),
    codeBlock: {
      languageLabel: i18n._(
        msg({
          message: "Code language",
          comment:
            "@context: Accessible label for the code block language picker in the compose editor",
        }),
      ),
      plainText: i18n._(
        msg({
          message: "Plain text",
          comment:
            "@context: Code block language option when no syntax highlighting language is selected",
        }),
      ),
    },
    detailsCallout: {
      summaryPlaceholder: i18n._(
        msg({
          message: "Title",
          comment:
            "@context: Placeholder for the title line of a collapsible section in the compose editor",
        }),
      ),
      stateLabel: i18n._(
        msg({
          message: "Starts as",
          comment:
            "@context: Accessible label for the picker that sets whether a collapsible block starts open or collapsed for readers",
        }),
      ),
      open: i18n._(
        msg({
          message: "Starts open",
          comment:
            "@context: Option for a collapsible block in the compose editor. Readers see it open at first",
        }),
      ),
      collapsed: i18n._(
        msg({
          message: "Starts collapsed",
          comment:
            "@context: Option for a collapsible block in the compose editor. Readers see only its title at first",
        }),
      ),
      kindLabel: i18n._(
        msg({
          message: "Callout type",
          comment:
            "@context: Accessible label for the picker that sets a callout to note, tip, important, warning, or caution",
        }),
      ),
    },
    tableControls: {
      toolbarLabel: i18n._(
        msg({
          message: "Table controls",
          comment: "@context: Accessible label for the compose table toolbar",
        }),
      ),
      addRowAbove: i18n._(
        msg({
          message: "Add row above",
          comment: "@context: Compose table action",
        }),
      ),
      addRowBelow: i18n._(
        msg({
          message: "Add row below",
          comment: "@context: Compose table action",
        }),
      ),
      addColumnBefore: i18n._(
        msg({
          message: "Add column before",
          comment: "@context: Compose table action",
        }),
      ),
      addColumnAfter: i18n._(
        msg({
          message: "Add column after",
          comment: "@context: Compose table action",
        }),
      ),
      options: i18n._(
        msg({
          message: "Table options",
          comment: "@context: Compose table menu button label",
        }),
      ),
      deleteRow: i18n._(
        msg({
          message: "Delete row",
          comment: "@context: Compose table action",
        }),
      ),
      deleteColumn: i18n._(
        msg({
          message: "Delete column",
          comment: "@context: Compose table action",
        }),
      ),
      toggleHeaderRow: i18n._(
        msg({
          message: "Toggle header row",
          comment: "@context: Compose table action",
        }),
      ),
      deleteTable: i18n._(
        msg({
          message: "Delete table",
          comment: "@context: Destructive compose table action",
        }),
      ),
      sizePickerLabel: i18n._(
        msg({
          message: "Choose table size",
          comment: "@context: Accessible title for the table dimension picker",
        }),
      ),
      insertTableSize: i18n._(
        msg({
          message: "Insert %rows% by %cols% table",
          comment:
            "@context: Accessible label for a table size option. %rows% and %cols% are replaced with dimensions",
        }),
      ),
    },
    languageLabel: i18n._(
      msg({
        message: "Language",
        comment: "@context: Compose field for the post's content language",
      }),
    ),
    languageAuto: i18n._(
      msg({
        message: "Detect",
        comment:
          "@context: Compose language option that leaves detection to Jant",
      }),
    ),
    languageAutoHint: i18n._(
      msg({
        message: "Read from what you write",
        comment: "@context: Help text under the compose language field",
      }),
    ),
    languageAutoDetected: i18n._(
      msg({
        message: "Read from what you write — looks like {language}",
        comment:
          "@context: Help text under the compose language field once a language has been detected",
      }),
      // Detected in the browser from the current text; see `translationOf`.
      { language: "{language}" },
    ),
    languageAutoPending: i18n._(
      msg({
        message: "Not enough text to tell yet — publishes in {language}",
        comment:
          "@context: Help text under the compose language field before there is enough writing to read a language out of; {language} is the one it would publish in meanwhile, which is the language of the page the composer was opened from",
      }),
      // Only known in the browser; see `translationOf`.
      { language: "{language}" },
    ),
    languageTriggerLabel: i18n._(
      msg({
        message: "Language: {language}",
        comment:
          "@context: Accessible name of the composer's language button, which sits beside Post and names the language this post would publish in",
      }),
      // Filled in the browser with whichever language that is; see
      // `translationOf`.
      { language: "{language}" },
    ),
    translationOf: i18n._(
      msg({
        message: "Translation of “{title}”",
        comment:
          "@context: Compose banner shown while writing a translation of an existing post",
      }),
      // The post being translated is only known in the browser, and Lingui
      // resolves an ICU message completely at `i18n._()` time — formatted with
      // no value, this slot would come out empty. Passing the placeholder back
      // as the value leaves it intact for the component to fill.
      { title: "{title}" },
    ),
    translationContext: i18n._(
      msg({
        message: "Translating",
        comment:
          "@context: Divider between the original post and the editor writing its translation, when the target language is not known yet",
      }),
    ),
    translationContextInLanguage: i18n._(
      msg({
        message: "Translating into {language}",
        comment:
          "@context: Divider between the original post above and the editor below, naming the language being written",
      }),
      // Filled in the browser from the chosen language; see `translationOf`.
      { language: "{language}" },
    ),
    translationContextOpen: i18n._(
      msg({
        message: "Open the original in a new tab",
        comment:
          "@context: Tooltip on the source post link above the compose editor while writing a translation",
      }),
    ),
    translationContextOriginal: i18n._(
      msg({
        message: "The original",
        comment:
          "@context: Accessible name of the scrollable panel holding the post being translated",
      }),
    ),
    translationContextHide: i18n._(
      msg({
        message: "Hide",
        comment:
          "@context: Button that folds away the original while writing its translation. Sits right after the words “Translating into …”, which is what makes it clear what gets hidden — the accessible name spells it out",
      }),
    ),
    translationContextHideLong: i18n._(
      msg({
        message: "Hide the original",
        comment:
          "@context: Accessible name of the button that folds away the post being translated",
      }),
    ),
    translationContextShow: i18n._(
      msg({
        message: "Show",
        comment:
          "@context: Button that brings back the folded-away original while writing its translation",
      }),
    ),
    translationContextShowLong: i18n._(
      msg({
        message: "Show the original",
        comment:
          "@context: Accessible name of the button that brings back the folded-away post being translated",
      }),
    ),
    collectionFormLabels: getCollectionFormLabels(i18n),
  } satisfies ComposeLabels;
  const labels = JSON.stringify(labelsObject).replace(/</g, "\\u003c");

  const languagesJson = JSON.stringify(languages ?? []).replace(
    /</g,
    "\\u003c",
  );

  const collectionsJson = JSON.stringify(
    (collections ?? []).map((c) => ({
      id: c.id,
      title: c.title,
      slug: c.slug,
    })),
  ).replace(/</g, "\\u003c");

  return (
    <jant-compose-dialog
      collections={collectionsJson}
      languages={languagesJson}
      {...(contextLanguage ? { "context-language": contextLanguage } : {})}
      labels={labels}
      upload-max-file-size={uploadMaxFileSize ?? 500}
      {...(pageMode ? { "page-mode": "" } : {})}
      {...(closeHref ? { "close-href": closeHref } : {})}
      {...(autoRestoreDraft ? { "auto-restore-draft": "" } : {})}
      {...(slashCommandDiscovered ? { "slash-command-discovered": "" } : {})}
    >
      {/* SSR fallback skeleton */}
      <div class="compose-dialog-inner">
        <div class="compose-body skel-section-md" />
      </div>
    </jant-compose-dialog>
  );
};

export const ComposeDialog: FC<ComposeDialogProps> = ({
  collections,
  uploadMaxFileSize,
  slashCommandDiscovered = false,
  languages,
  contextLanguage,
}) => {
  return (
    <dialog id="compose-dialog" class="compose-dialog">
      <ComposeForm
        collections={collections}
        uploadMaxFileSize={uploadMaxFileSize}
        slashCommandDiscovered={slashCommandDiscovered}
        languages={languages}
        contextLanguage={contextLanguage}
      />
    </dialog>
  );
};
