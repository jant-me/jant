/**
 * Posts the composer has sent and is not done saving.
 *
 * The composer closes as soon as a post is sent, and its files may take
 * minutes more. The bridge registers the save here, so the composer can tell
 * that a post is on its way, and take it back when the author opens it again
 * before it is done.
 */

import type { ComposeAttachment } from "./components/compose-types.js";

/**
 * The files a save was waiting for, each as it stands when asked: uploading,
 * done, or failed. Asked for at the moment they go into an editor, because an
 * upload that finishes before then has no attachment to report to.
 */
export type PendingUploads = () => ComposeAttachment[];

export interface ComposeSubmission {
  /** The post being saved, or null for one the server has not been asked for by ID. */
  postId: string | null;
  /**
   * Stop the save and hand back the files it was waiting for. Null once the
   * last request is out and it can't stop.
   */
  takeBack: () => PendingUploads | null;
}

const submissions = new Set<ComposeSubmission>();

/**
 * Register a save that has started.
 *
 * @param submission - The save
 * @returns Call when it is over, whatever the result
 * @example
 * const end = beginSubmission({ postId, takeBack });
 */
export function beginSubmission(submission: ComposeSubmission): () => void {
  submissions.add(submission);
  return () => {
    submissions.delete(submission);
  };
}

/** Whether anything is still uploading or being saved. */
export function hasActiveSubmissions(): boolean {
  return submissions.size > 0;
}

/**
 * Whether this page is still saving a post.
 *
 * @param postId - The post to ask about
 * @returns True while its save runs
 */
export function isPostBeingSaved(postId: string): boolean {
  return [...submissions].some((submission) => submission.postId === postId);
}

/**
 * Take a post back from a save still waiting for its files.
 *
 * Otherwise the two would race: the save would put back the attachments the
 * author has since changed.
 *
 * @param postId - The post being opened
 * @returns The files it was waiting for, to go on uploading in the composer
 * @example
 * const uploads = takeBackSubmission(id);
 */
export function takeBackSubmission(postId: string): PendingUploads {
  const taken = [...submissions]
    .filter((submission) => submission.postId === postId)
    .flatMap((submission) => submission.takeBack() ?? []);
  return () => taken.flatMap((uploads) => uploads());
}
