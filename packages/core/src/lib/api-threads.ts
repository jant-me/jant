/**
 * API Thread responses
 *
 * The Thread object the author API, the public API, and MCP return. One shape
 * for all three, parameterized by how each surface renders a Post and how it
 * names one: the author API's Post is the editing view, the public API's the
 * reading view.
 */

import type { ThreadService, ThreadSummary } from "../services/thread.js";
import type { PostService } from "../services/post.js";
import type { WanderService } from "../services/wander.js";
import type { AppConfig, Post } from "../types.js";
import { isListedForReader } from "../types/constants.js";
import { canViewWander } from "./wander-access.js";
import {
  loadApiPostResponses,
  type ApiPostResponse,
  type ApiPostResponseDeps,
} from "./api-posts.js";
import {
  loadPublicPostResponses,
  type PublicPostResponse,
  type PublicResponseDeps,
} from "./api-public-posts.js";
import { encodeThreadPostsCursorAfter } from "./post-list-cursor.js";
import type { PostContent } from "./schemas.js";
import { getPostPath, toPublicPath } from "./url.js";

/**
 * The homepage fold of one Thread: what it shows either side of the gap, and
 * how much it hides. Which replies it keeps is the site's choice
 * (`lib/thread-fold.ts`) and may change; `hidden` always says how many it left
 * out, so a caller never has to work it out.
 */
export interface ApiThreadFold<P, G> {
  /** The earliest replies, as context. */
  leading: P[];
  /** How many replies the fold leaves out, between `leading` and `trailing`. */
  hidden: number;
  /** The first reply left out, where a link to the rest opens; null if none. */
  gap: G | null;
  /** The latest replies, oldest first; the newest reply is the last. */
  trailing: P[];
}

/** One Thread, as a Thread list or lookup returns it. */
export interface ApiThreadResponse<P, G> {
  /** The Thread's ID, which is its root Post's ID. */
  id: string;
  /** Published Posts in the Thread, the root included. */
  postCount: number;
  /** Newest post in the Thread, quiet replies excluded. */
  lastActivityAt: number;
  /** Newest post in the Thread, quiet replies included. */
  threadUpdatedAt: number;
  root: P;
  /** Present when the request asked for it. */
  fold?: ApiThreadFold<P, G>;
}

/** How the author API and MCP name a Post a fold leaves out. */
export interface ApiThreadGap {
  id: string;
  slug: string;
  /** Lists the Thread's posts from this one on: the replies the fold hides. */
  cursor: string;
}

/** The author API's and MCP's Thread object. */
export type ApiAuthorThreadResponse = ApiThreadResponse<
  ApiPostResponse,
  ApiThreadGap
>;

/** How the public API names a Post a fold leaves out: with its address. */
export interface PublicThreadGap extends ApiThreadGap {
  permalink: string;
}

/** The public API's Thread object. */
export type PublicThreadResponse = ApiThreadResponse<
  PublicPostResponse,
  PublicThreadGap
>;

/**
 * Every Post a set of Thread responses renders, so their attachments and
 * counts can be read in one batch: each root, then the replies its fold shows.
 *
 * @param summaries - Threads to respond with
 * @returns The Posts, each once
 * @example
 * const responses = await render(collectThreadResponsePosts(summaries));
 */
export function collectThreadResponsePosts(summaries: ThreadSummary[]): Post[] {
  const seen = new Map<string, Post>();
  for (const { root, fold } of summaries) {
    seen.set(root.id, root);
    if (!fold) continue;
    for (const post of [
      ...fold.leadingReplies,
      ...fold.trailingReplies,
      fold.latestReply,
    ]) {
      seen.set(post.id, post);
    }
  }
  return [...seen.values()];
}

/**
 * One Thread's response, from Post responses already rendered.
 *
 * @param summary - The Thread
 * @param respond - The rendered response for a Post in it
 * @param reference - How the surface names the Post a fold leaves out, given
 *   the cursor that lists the Thread's posts from it on
 * @returns The Thread object
 * @example
 * toApiThreadResponse(summary, (post) => byId.get(post.id)!, toGap);
 */
export function toApiThreadResponse<P, G>(
  summary: ThreadSummary,
  respond: (post: Post) => P,
  reference: (post: Post, cursor: string) => G,
): ApiThreadResponse<P, G> {
  const { root, fold } = summary;
  const response: ApiThreadResponse<P, G> = {
    id: root.id,
    postCount: summary.postCount,
    lastActivityAt: root.lastActivityAt,
    threadUpdatedAt: root.threadUpdatedAt,
    root: respond(root),
  };
  if (fold === null) {
    response.fold = { leading: [], hidden: 0, gap: null, trailing: [] };
  } else if (fold) {
    response.fold = {
      leading: fold.leadingReplies.map(respond),
      hidden: fold.hiddenCount,
      gap: fold.firstHiddenReply
        ? reference(
            fold.firstHiddenReply,
            // The hidden run starts right after the last Post the fold shows
            // above it.
            encodeThreadPostsCursorAfter(fold.leadingReplies.at(-1) ?? root),
          )
        : null,
      trailing: [...fold.trailingReplies, fold.latestReply].map(respond),
    };
  }
  return response;
}

/**
 * The author API's and MCP's Thread objects for Threads already listed.
 *
 * @param deps - Services and app config
 * @param summaries - Threads to respond with, in order
 * @param options - `content: "markdown"` returns `bodyMarkdown` on every Post
 * @returns One Thread object per summary, in the same order
 * @example
 * const threads = await loadApiThreadResponses(c.var, page.threads);
 */
export async function loadApiThreadResponses(
  deps: ApiPostResponseDeps,
  summaries: ThreadSummary[],
  options: { content?: PostContent } = {},
): Promise<ApiAuthorThreadResponse[]> {
  return buildThreadResponses(
    summaries,
    (posts) => loadApiPostResponses(deps, posts, options),
    (post, cursor) => ({ id: post.id, slug: post.slug, cursor }),
  );
}

/**
 * The public API's Thread objects for Threads already listed.
 *
 * @param deps - Services and app config
 * @param summaries - Threads to respond with, in order
 * @param options - `content: "markdown"` returns `bodyMarkdown` on every Post
 * @returns One Thread object per summary, in the same order
 * @example
 * const threads = await loadPublicThreadResponses(c.var, page.threads, {});
 */
export async function loadPublicThreadResponses(
  deps: PublicResponseDeps,
  summaries: ThreadSummary[],
  options: { content?: PostContent } = {},
): Promise<PublicThreadResponse[]> {
  const gapPostIds = summaries.flatMap((summary) =>
    summary.fold?.firstHiddenReply ? [summary.fold.firstHiddenReply.id] : [],
  );
  const gapAliases = await deps.services.paths.getPostAliases(gapPostIds);
  return buildThreadResponses(
    summaries,
    (posts) => loadPublicPostResponses(deps, posts, options),
    (post, cursor) => ({
      id: post.id,
      slug: post.slug,
      permalink: toPublicPath(
        getPostPath(post.slug, gapAliases.get(post.id)?.[0]),
        deps.appConfig.sitePathPrefix,
      ),
      cursor,
    }),
  );
}

/** One related Thread paired with its normalized semantic similarity score (0..1). */
export interface ApiRelatedThreadItem<T> {
  thread: T;
  score: number;
}

export type RelatedThreadLoadDeps = {
  services: {
    wander: Pick<WanderService, "getRelatedThreadScores">;
    posts: Pick<PostService, "getByIds">;
    threads: Pick<ThreadService, "summarize">;
  };
  appConfig: AppConfig;
};

async function selectRelatedThreadRoots(
  deps: RelatedThreadLoadDeps,
  root: Post,
  options: { asAuthor: boolean; limit: number },
): Promise<Array<{ root: Post; score: number }>> {
  if (!canViewWander(deps.appConfig, options.asAuthor)) {
    return [];
  }
  const neighbors = await deps.services.wander.getRelatedThreadScores({
    threadId: root.id,
    asAuthor: options.asAuthor,
  });
  if (neighbors.length === 0) return [];

  const fetched = await deps.services.posts.getByIds(
    neighbors.map((neighbor) => neighbor.threadId),
  );
  const byId = new Map(fetched.map((post) => [post.id, post] as const));

  const matched: Array<{ root: Post; score: number }> = [];
  for (const neighbor of neighbors) {
    const candidate = byId.get(neighbor.threadId);
    if (!candidate || candidate.status !== "published") continue;
    const visibility = candidate.visibility ?? "public";
    if (!options.asAuthor && !isListedForReader(visibility)) continue;
    if (
      deps.appConfig.multilingualEnabled &&
      root.language &&
      candidate.language !== root.language
    ) {
      continue;
    }
    matched.push({ root: candidate, score: neighbor.score });
    if (matched.length >= options.limit) break;
  }
  return matched;
}

/**
 * Related Threads for the author API and author MCP, ordered by semantic
 * similarity from precomputed `thread_neighbor` edges.
 *
 * @param deps - Services and app config
 * @param root - Root Post of the source Thread
 * @param options - Result limit and optional body content format
 * @returns Related Thread objects paired with normalized 0..1 similarity scores
 * @example
 * const related = await loadApiRelatedThreadResponses(c.var, root, { limit: 10 });
 */
export async function loadApiRelatedThreadResponses(
  deps: ApiPostResponseDeps & RelatedThreadLoadDeps,
  root: Post,
  options: { limit: number; content?: PostContent },
): Promise<ApiRelatedThreadItem<ApiAuthorThreadResponse>[]> {
  const matched = await selectRelatedThreadRoots(deps, root, {
    asAuthor: true,
    limit: options.limit,
  });
  if (matched.length === 0) return [];
  const summaries = await deps.services.threads.summarize(
    matched.map((item) => item.root),
    { fold: false },
  );
  const threads = await loadApiThreadResponses(deps, summaries, {
    content: options.content,
  });
  return threads.map((thread, index) => ({
    thread,
    score: matched[index]?.score ?? 0,
  }));
}

/**
 * Related public Threads for the public API and public MCP, ordered by
 * semantic similarity from precomputed `thread_neighbor` edges.
 *
 * @param deps - Services and app config
 * @param root - Root Post of the source Thread
 * @param options - Result limit and optional body content format
 * @returns Related public Thread objects paired with normalized 0..1 similarity scores
 * @example
 * const related = await loadPublicRelatedThreadResponses(c.var, root, { limit: 10 });
 */
export async function loadPublicRelatedThreadResponses(
  deps: PublicResponseDeps & RelatedThreadLoadDeps,
  root: Post,
  options: { limit: number; content?: PostContent },
): Promise<ApiRelatedThreadItem<PublicThreadResponse>[]> {
  const matched = await selectRelatedThreadRoots(deps, root, {
    asAuthor: false,
    limit: options.limit,
  });
  if (matched.length === 0) return [];
  const summaries = await deps.services.threads.summarize(
    matched.map((item) => item.root),
    { fold: false },
  );
  const threads = await loadPublicThreadResponses(deps, summaries, {
    content: options.content,
  });
  return threads.map((thread, index) => ({
    thread,
    score: matched[index]?.score ?? 0,
  }));
}

/** Render every Post the Threads show in one batch, then assemble them. */
async function buildThreadResponses<P, G>(
  summaries: ThreadSummary[],
  render: (posts: Post[]) => Promise<P[]>,
  reference: (post: Post, cursor: string) => G,
): Promise<ApiThreadResponse<P, G>[]> {
  const posts = collectThreadResponsePosts(summaries);
  const responses = await render(posts);
  const byId = new Map(
    posts.map((post, index) => [post.id, responses[index]] as const),
  );
  return summaries.map((summary) =>
    toApiThreadResponse(
      summary,
      (post) => {
        const response = byId.get(post.id);
        if (!response) throw new Error(`No response built for post ${post.id}`);
        return response;
      },
      reference,
    ),
  );
}
