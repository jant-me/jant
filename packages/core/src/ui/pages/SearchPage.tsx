/**
 * Search Page
 *
 * Dedicated search result UI — compact per-type cards, not full timeline cards.
 * Each card shows only what's relevant: title/domain/quote + FTS snippet.
 */

import { msg } from "@lingui/core/macro";
import type { FC } from "hono/jsx";
import { useLingui } from "../../i18n/context.js";
import type { SearchPageProps, SearchResultView } from "../../types.js";
import {
  extractDisplayDomain,
  sanitizeUrl,
  toPublicPath,
} from "../../lib/url.js";
import { Icon } from "../shared/Icon.js";
import { PagePagination } from "../shared/Pagination.js";
import {
  CompactCollectionTags,
  PostMenuTriggerButton,
} from "../shared/PostFooter.js";
import { getPostArticleAttributes } from "../shared/post-article-attributes.js";

const SearchSnippet: FC<{
  snippet: string;
  externalHref?: string;
}> = ({ snippet, externalHref }) =>
  externalHref ? (
    <p class="search-snippet">
      <a
        href={externalHref}
        target="_blank"
        rel="noopener noreferrer"
        class="search-result-url-snippet"
        dangerouslySetInnerHTML={{ __html: snippet }}
      />
    </p>
  ) : (
    <p class="search-snippet" dangerouslySetInnerHTML={{ __html: snippet }} />
  );

const SearchResultCard: FC<{
  result: SearchResultView;
  isAuthenticated?: boolean;
}> = ({ result, isAuthenticated }) => {
  const { post, snippet, titleHighlighted, quoteHighlighted, snippetFromUrl } =
    result;

  const safeUrl = post.url ? sanitizeUrl(post.url) : "";
  const domain = safeUrl ? extractDisplayDomain(safeUrl) : null;
  const externalLabel = domain || safeUrl;
  const isUrlSnippet = Boolean(snippetFromUrl && snippet && safeUrl);

  const isChildPost = !!post.replyToId || !!post.threadRootId;
  const visibleCollections = isChildPost ? [] : post.collections;
  const hasCollections = visibleCollections.length > 0;

  const postAttrs = getPostArticleAttributes(post);

  const footer = (
    <footer class="post-menu-footer mt-2">
      <div class="flex items-center gap-2 text-xs text-muted-foreground">
        <span class="badge-outline">{post.format}</span>
        <a href={post.permalink} class="hover:underline">
          <time datetime={post.publishedAt}>{post.publishedAtFormatted}</time>
        </a>
        <CompactCollectionTags
          collections={visibleCollections}
          showSeparator={hasCollections}
        />
      </div>
      {isAuthenticated && (
        <div class="post-menu-actions">
          <PostMenuTriggerButton />
        </div>
      )}
    </footer>
  );

  // ── Link ──────────────────────────────────────────────────────────────────
  if (post.format === "link") {
    const hasTitle = Boolean(titleHighlighted ?? post.title);
    const faviconEl = post.previewIconUrl && (
      <img
        src={post.previewIconUrl}
        alt=""
        width={14}
        height={14}
        loading="lazy"
        decoding="async"
        class="search-result-external-favicon"
      />
    );
    return (
      <article {...postAttrs}>
        {safeUrl && (
          <div class="mb-1">
            {hasTitle ? (
              <span class="search-result-external-meta">
                {faviconEl}
                <span>{externalLabel}</span>
              </span>
            ) : (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                class="search-result-external-link"
              >
                {faviconEl}
                <span>{externalLabel}</span>
                <Icon
                  name="link-title-arrow"
                  class="search-result-external-icon"
                />
              </a>
            )}
          </div>
        )}
        {hasTitle && (
          <h3 class="search-page-result-title">
            <a
              href={safeUrl || post.permalink}
              target={safeUrl ? "_blank" : undefined}
              rel={safeUrl ? "noopener noreferrer" : undefined}
              class="feed-link-title-link"
            >
              {titleHighlighted ? (
                <span
                  class="feed-link-title-text"
                  dangerouslySetInnerHTML={{ __html: titleHighlighted }}
                />
              ) : (
                <span class="feed-link-title-text">{post.title}</span>
              )}
              {safeUrl && (
                <>
                  {"\u2060"}
                  <Icon name="link-title-arrow" class="feed-link-title-arrow" />
                </>
              )}
            </a>
          </h3>
        )}
        {snippet && (
          <SearchSnippet
            snippet={snippet}
            externalHref={isUrlSnippet ? safeUrl : undefined}
          />
        )}
        {footer}
      </article>
    );
  }

  // ── Quote ─────────────────────────────────────────────────────────────────
  if (post.format === "quote") {
    const quoteContent = quoteHighlighted ?? post.quoteText;
    const hasTitle = Boolean(titleHighlighted ?? post.title);
    const foldUrlSnippetIntoSource = !hasTitle && isUrlSnippet;
    const showAttribution = hasTitle || Boolean(safeUrl);

    const attributionEl = showAttribution && (
      <div class={`search-quote-attribution${quoteContent ? "" : " mb-1"}`}>
        <span aria-hidden="true">—</span>{" "}
        {safeUrl ? (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="search-result-source-link"
          >
            {titleHighlighted ? (
              <span dangerouslySetInnerHTML={{ __html: titleHighlighted }} />
            ) : post.title ? (
              <span>{post.title}</span>
            ) : foldUrlSnippetIntoSource && snippet ? (
              <span dangerouslySetInnerHTML={{ __html: snippet }} />
            ) : (
              <span>{externalLabel}</span>
            )}
            <Icon name="link-domain" class="search-result-external-icon" />
          </a>
        ) : titleHighlighted ? (
          <span dangerouslySetInnerHTML={{ __html: titleHighlighted }} />
        ) : (
          <span>{post.title}</span>
        )}
      </div>
    );

    return (
      <article {...postAttrs}>
        {quoteContent ? (
          <blockquote class="feed-quote mb-1">
            {quoteHighlighted ? (
              <p
                class="text-base"
                dangerouslySetInnerHTML={{ __html: quoteHighlighted }}
              />
            ) : (
              <p class="text-base">{post.quoteText}</p>
            )}
            {attributionEl}
          </blockquote>
        ) : (
          attributionEl
        )}
        {snippet && !foldUrlSnippetIntoSource && (
          <SearchSnippet
            snippet={snippet}
            externalHref={isUrlSnippet ? safeUrl : undefined}
          />
        )}
        {footer}
      </article>
    );
  }

  // ── Note with title (article) ─────────────────────────────────────────────
  if (post.title) {
    return (
      <article {...postAttrs}>
        <h3 class="search-page-result-title">
          {titleHighlighted ? (
            <a
              href={post.permalink}
              class="hover:underline"
              dangerouslySetInnerHTML={{ __html: titleHighlighted }}
            />
          ) : (
            <a href={post.permalink} class="hover:underline">
              {post.title}
            </a>
          )}
        </h3>
        {snippet && (
          <p
            class="search-snippet"
            dangerouslySetInnerHTML={{ __html: snippet }}
          />
        )}
        {footer}
      </article>
    );
  }

  // ── Untitled note ─────────────────────────────────────────────────────────
  // Snippet is the primary content here (no title), so use normal text color.
  return (
    <article {...postAttrs}>
      {snippet ? (
        <a href={post.permalink} class="block hover:opacity-80">
          <p
            class="search-snippet-primary"
            dangerouslySetInnerHTML={{ __html: snippet }}
          />
        </a>
      ) : (
        <a
          href={post.permalink}
          class="block text-sm text-muted-foreground hover:underline"
        >
          {post.publishedAtFormatted}
        </a>
      )}
      {footer}
    </article>
  );
};

export const SearchPage: FC<SearchPageProps> = ({
  query,
  results,
  error,
  hasMore,
  page,
  basePath = "",
  isAuthenticated,
}) => {
  const { i18n } = useLingui();

  return (
    <div class="search-page py-6">
      <h1 class="search-page-title">
        {i18n._(
          msg({
            message: "Search",
            comment: "@context: Search page title",
          }),
        )}
      </h1>

      {/* Search form */}
      <form
        method="get"
        action={toPublicPath("/search", basePath)}
        class="mb-8"
      >
        <div class="search-page-field">
          <svg
            class="search-page-field-icon"
            xmlns="http://www.w3.org/2000/svg"
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2.2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.35-4.35" />
          </svg>
          <input
            type="search"
            name="q"
            class="search-page-input"
            placeholder={i18n._(
              msg({
                message: "Search posts...",
                comment: "@context: Search input placeholder",
              }),
            )}
            value={query}
            autofocus={!query}
          />
          <button type="submit" class="search-page-submit">
            {i18n._(
              msg({
                message: "Search",
                comment: "@context: Search submit button",
              }),
            )}
          </button>
        </div>
      </form>

      {/* Error */}
      {error && (
        <div class="alert-destructive mb-6">
          <h2>
            {error === "rate-limited"
              ? i18n._(
                  msg({
                    message: "Too many searches. Wait a minute and try again.",
                    comment:
                      "@context: Search page error when a signed-out reader searches too often",
                  }),
                )
              : i18n._(
                  msg({
                    message: "Search failed. Try again in a moment.",
                    comment:
                      "@context: Search page error when the search fails",
                  }),
                )}
          </h2>
        </div>
      )}

      {/* Results */}
      {query && !error && (
        <div>
          <p class="text-sm text-muted-foreground mb-4">
            {results.length === 0
              ? i18n._(
                  msg({
                    message: "No results. Try different keywords.",
                    comment: "@context: Search empty results",
                  }),
                )
              : i18n._(
                  msg({
                    message:
                      "{count, plural, one {Found # result} other {Found # results}}",
                    comment: "@context: Search results count - multiple",
                  }),
                  {
                    count: results.length,
                  },
                )}
          </p>

          {results.length > 0 && (
            <>
              <div class="flex flex-col divide-y divide-border">
                {results.map((result) => (
                  <div key={result.post.id} class="py-4 first:pt-0 last:pb-0">
                    <SearchResultCard
                      result={result}
                      isAuthenticated={isAuthenticated}
                    />
                  </div>
                ))}
              </div>

              <PagePagination
                baseUrl={
                  toPublicPath("/search", basePath) +
                  "?q=" +
                  encodeURIComponent(query)
                }
                currentPage={page}
                hasMore={hasMore}
              />
            </>
          )}
        </div>
      )}
    </div>
  );
};
