/**
 * Single Post Page
 *
 * Single post view — clean, no card border, with divider footer.
 * When `threadPosts` is provided, renders the full thread with the current
 * post highlighted and scroll-targeted. Ancestors above the current post are
 * wrapped in the same collapsible shell used on the home feed
 * (`.thread-context-shell`), driven by the shared `thread-context.ts`
 * client logic.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../i18n/context.js";
import type {
  PostPageProps,
  PostView,
  TimelineCardDisplayOptions,
} from "../../types.js";
import { enhancePostHeadings } from "../../lib/post-toc.js";
import { TimelineItemFromPost } from "../feed/TimelineItem.js";
import { DecorativeQuoteMark } from "../shared/DecorativeQuoteMark.js";
import { PostToc } from "./PostToc.js";

const PREVIEW_DISPLAY: TimelineCardDisplayOptions = {
  footer: { hideActions: true, hideReply: true, hideTimestamp: false },
};

const renderThreadItem = (
  tp: PostView,
  currentId: string,
  isPreview: boolean,
) => {
  const isCurrent = tp.id === currentId;
  return (
    <div
      key={tp.id}
      id={`post-${tp.id}`}
      class={`thread-item thread-detail-item${isCurrent ? " thread-item-current" : ""}`}
      {...(isCurrent ? { "data-post-current": "" } : {})}
    >
      <TimelineItemFromPost
        post={tp}
        mode="detail"
        display={
          isPreview ? PREVIEW_DISPLAY : { footer: { hideTimestamp: false } }
        }
      />
    </div>
  );
};

const ThreadDetail: FC<{
  post: PostView;
  threadPosts: PostView[];
  isPreview: boolean;
}> = ({ post, threadPosts, isPreview }) => {
  const { i18n } = useLingui();
  const showMoreLabel = i18n._(
    msg({
      message: "Show more",
      comment: "@context: Expand faded thread ancestor context in the feed",
    }),
  );
  const showLessLabel = i18n._(
    msg({
      message: "Show less",
      comment:
        "@context: Collapse expanded thread ancestor context in the feed",
    }),
  );

  const currentIndex = threadPosts.findIndex((tp) => tp.id === post.id);
  const ancestors = currentIndex > 0 ? threadPosts.slice(0, currentIndex) : [];
  const currentAndAfter =
    currentIndex >= 0 ? threadPosts.slice(currentIndex) : threadPosts;

  return (
    <div class="thread-group thread-group-detail">
      {ancestors.length > 0 && (
        <>
          <div
            class="thread-context-shell"
            data-thread-context
            data-collapsed=""
          >
            {ancestors.map((tp) => renderThreadItem(tp, post.id, isPreview))}
          </div>
          <button
            type="button"
            class="thread-context-toggle"
            data-thread-context-toggle
            data-label-more={showMoreLabel}
            data-label-less={showLessLabel}
            aria-expanded="false"
          >
            <span class="thread-context-toggle-label">{showMoreLabel}</span>
            <svg
              class="thread-context-toggle-chevron"
              viewBox="0 0 16 16"
              aria-hidden="true"
            >
              <path
                d="M4 6l4 4 4-4"
                fill="none"
                stroke="currentColor"
                stroke-width="1.5"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </button>
        </>
      )}
      {currentAndAfter.map((tp) => renderThreadItem(tp, post.id, isPreview))}
    </div>
  );
};

export const PostPage: FC<PostPageProps> = ({
  post,
  threadPosts,
  isPreview = false,
  translations = [],
  relatedPosts = [],
  wanderFromHref,
}) => {
  const { i18n } = useLingui();
  const headings =
    post.format === "note" && post.bodyHtml
      ? enhancePostHeadings(post.bodyHtml, {
          getAnchorLabel: (heading) =>
            i18n._(
              msg({
                message: "Copy link to {heading}",
                comment:
                  "@context: Accessible label for the anchor link next to a post heading",
              }),
              { heading },
            ),
        })
      : null;
  const currentPost =
    headings && headings.entries.length > 0
      ? { ...post, bodyHtml: headings.bodyHtml }
      : post;

  return (
    <div
      data-post-view
      data-post-view-id={post.id}
      data-thread-root-id={post.threadRootId ?? post.id}
    >
      {headings?.showToc && <PostToc entries={headings.entries} />}
      {threadPosts && threadPosts.length > 1 ? (
        <ThreadDetail
          post={currentPost}
          threadPosts={
            headings && headings.entries.length > 0
              ? threadPosts.map((item) =>
                  item.id === post.id ? currentPost : item,
                )
              : threadPosts
          }
          isPreview={isPreview}
        />
      ) : (
        <TimelineItemFromPost
          post={currentPost}
          mode="detail"
          display={isPreview ? PREVIEW_DISPLAY : undefined}
        />
      )}
      {/* One quiet sentence after the post, whatever its format — the
          translations are an aside about the post, not part of it. Listed
          in full rather than behind a dropdown: one or two entries is the
          norm, and the reader who needs this is scanning for their own
          language's name. The globe is the header switcher's own mark, the
          one thing on the page that already means "language". */}
      {translations.length > 0 && (
        <p class="post-translations" data-post-translations>
          <svg
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
            class="post-translations-globe"
          >
            <circle cx="12" cy="12" r="10" />
            <path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20" />
            <path d="M2 12h20" />
          </svg>
          {i18n._(
            msg({
              message: "Also available in",
              comment:
                "@context: Label before links to this post's translations",
            }),
          )}{" "}
          {translations.map((translation, index) => (
            <span key={translation.lang}>
              {index > 0 ? <span>, </span> : null}
              <a
                href={translation.href}
                hreflang={translation.lang}
                lang={translation.lang}
              >
                {translation.label}
              </a>
            </span>
          ))}
        </p>
      )}
      {relatedPosts.length > 0 && (
        <aside
          class="post-related"
          data-post-related
          aria-label={i18n._(
            msg({
              message: "Related posts",
              comment:
                "@context: Landmark label for related posts at the bottom of a post page",
            }),
          )}
        >
          <hr class="feed-divider post-related-divider" aria-hidden="true" />
          <div class="post-related-header">
            <h2 class="post-related-heading">
              {i18n._(
                msg({
                  message: "Related",
                  comment:
                    "@context: Section heading for semantically related posts under a post",
                }),
              )}
            </h2>
          </div>
          <ul class="post-related-list">
            {relatedPosts.map((item) => (
              <li key={item.threadId} class="post-related-item">
                <a
                  href={item.href}
                  class="post-related-row"
                  data-related-format={item.format}
                >
                  <span class="post-related-main">
                    {item.format === "quote" ? (
                      <>
                        <span class="post-related-quote-block">
                          <DecorativeQuoteMark class="feed-quote-mark post-related-quote-mark" />
                          <span class="feed-quote-content post-related-quote-content">
                            {item.quoteText ?? item.summary ?? item.excerpt}
                          </span>
                        </span>
                        {(item.title || item.linkDomain) && (
                          <span class="post-related-quote-source">
                            — {item.title ?? item.linkDomain}
                          </span>
                        )}
                      </>
                    ) : item.format === "link" ? (
                      <>
                        {item.linkDomain && (
                          <span class="feed-link-domain post-related-link-domain">
                            {item.previewIconUrl && (
                              <img
                                src={item.previewIconUrl}
                                alt=""
                                width={14}
                                height={14}
                                loading="lazy"
                                decoding="async"
                                class="feed-link-domain-favicon"
                              />
                            )}
                            <span>{item.linkDomain}</span>
                          </span>
                        )}
                        {item.title ? (
                          <>
                            <span class="post-related-title">{item.title}</span>
                            {item.summary && (
                              <span class="post-related-summary">
                                {item.summary}
                              </span>
                            )}
                          </>
                        ) : (
                          <span class="post-related-excerpt">
                            {item.excerpt}
                          </span>
                        )}
                      </>
                    ) : item.title ? (
                      <>
                        <span class="post-related-title">{item.title}</span>
                        {item.summary && (
                          <span class="post-related-summary">
                            {item.summary}
                          </span>
                        )}
                      </>
                    ) : (
                      <span class="post-related-excerpt">{item.excerpt}</span>
                    )}
                    <span class="post-related-meta">
                      <span class="post-related-date">{item.dateLabel}</span>
                      {item.isPrivate && (
                        <>
                          <span class="post-related-dot" aria-hidden="true">
                            ·
                          </span>
                          <span class="post-related-private">
                            {i18n._(
                              msg({
                                message: "Private",
                                comment:
                                  "@context: Badge on a private related post visible only to the signed-in author",
                              }),
                            )}
                          </span>
                        </>
                      )}
                    </span>
                  </span>
                  <svg
                    class="post-related-arrow"
                    xmlns="http://www.w3.org/2000/svg"
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.75"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <path d="M5 12h14" />
                    <path d="m12 5 7 7-7 7" />
                  </svg>
                </a>
              </li>
            ))}
          </ul>
          {wanderFromHref && (
            <div class="post-related-footer">
              <a href={wanderFromHref} class="post-related-wander">
                <svg
                  class="post-related-wander-icon"
                  xmlns="http://www.w3.org/2000/svg"
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.85"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z" />
                  <path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z" />
                  <path d="M16 17h4" />
                  <path d="M4 13h4" />
                </svg>
                <span>
                  {i18n._(
                    msg({
                      message: "Wander from here",
                      comment:
                        "@context: Link at the bottom of a post's Related section to start wandering from this post",
                    }),
                  )}
                </span>
                <span class="post-related-wander-arrow" aria-hidden="true">
                  →
                </span>
              </a>
            </div>
          )}
        </aside>
      )}
      {/* Public integration slot — code injection (giscus, Webmentions, etc.) appends here. */}
      <div data-post-end />
    </div>
  );
};
