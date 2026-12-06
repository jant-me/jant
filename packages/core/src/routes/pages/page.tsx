/**
 * Catch-all Route
 *
 * Resolves post slugs, aliases, redirects, and collection aliases.
 * Must be registered last.
 */

import { msg } from "@lingui/core/macro";
import { Hono, type Context } from "hono";
import type { Bindings } from "../../types.js";
import type { AppVariables } from "../../types/app-context.js";
import { getI18n } from "../../i18n/index.js";
import { requireAuth } from "../../middleware/auth.js";
import { PostPage } from "../../ui/pages/PostPage.js";
import { DraftPreviewBar } from "../../ui/shared/DraftPreviewBar.js";
import { getNavigationData } from "../../lib/navigation.js";
import { renderPublicPage } from "../../lib/render.js";
import { buildPageTitle } from "../../lib/page-title.js";
import { buildPostMeta } from "../../lib/post-meta.js";
import { isReservedPath } from "../../lib/constants.js";
import {
  assemblePostPageDisplay,
  type PostPageDisplayData,
} from "../../lib/post-display.js";
import { buildArticleJsonLd } from "../../lib/structured-data.js";
import {
  extractDisplayDomain,
  getPostPath,
  isFullUrl,
  normalizePath,
  redirectTargetHref,
  sanitizeUrl,
  toAbsoluteAssetUrl,
  toAbsoluteSiteUrl,
  toPublicPath,
  withRequestQuery,
} from "../../lib/url.js";
import {
  buildLanguageSwitcher,
  isPrefixedLanguageView,
  languageScopeBasePath,
  toViewPath,
  viewRelativePath,
  type LanguageAlternate,
} from "../../lib/view-language.js";
import {
  canViewWander,
  shouldShowRelatedPosts,
} from "../../lib/wander-access.js";
import { createMediaContext, resolvePreviewIconUrl } from "../../lib/view.js";
import { getOrBuildEntry } from "../../i18n/supported-locales.js";
import { ABOUT_PAGE_SLUG } from "../../services/about-page.js";
import type { ResolvedPath } from "../../services/path.js";
import type { Post } from "../../types.js";
import { renderArchivePage, renderArchiveRoute } from "./archive.js";
import { renderCollectionFeed, renderCollectionPage } from "./collection.js";
import { renderCollectionsDirectory } from "./collections.js";
import { renderFeaturedPage } from "./featured.js";
import { renderHomePage } from "./home.js";
import { renderLlmsTxtResponse } from "../agent-discovery.js";
import {
  renderSmartCollectionFeed,
  renderSmartCollectionPage,
} from "./smart-collection.js";
import {
  markdownResponse,
  renderPostThreadMarkdown,
  toMarkdownHref,
  wantsMarkdown,
} from "../../lib/markdown-page.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

export const pageRoutes = new Hono<Env>();

interface TextPreviewAutoOpen {
  html: string;
  shareHref: string;
  postHref: string;
  /** Attachment summary used as page title for link previews */
  attachmentTitle: string;
  /** Media ID so the dialog can lazy-fetch the markdown source for Copy */
  mediaId: string;
}

/**
 * Build the canonical absolute URL for a post page.
 *
 * Reply URLs render the full thread, so search engines see overlapping
 * content at every reply URL. Point the canonical to the thread root so
 * crawlers consolidate ranking on one URL.
 *
 * The root post is always at index 0 of `threadPostViews`: Thread order puts
 * the root first even when a reply is older than it. When `threadPostViews` is
 * undefined the post is not part of a multi-post thread, so the post itself is
 * the root.
 */
function buildPostCanonicalHref(
  postView: { permalink: string },
  threadPostViews: Array<{ permalink: string }> | undefined,
  siteUrl: string,
): string {
  const rootPermalink = threadPostViews?.[0]?.permalink ?? postView.permalink;
  if (!siteUrl) return rootPermalink;
  return new URL(rootPermalink, siteUrl).toString();
}

/**
 * Build the `BlogPosting` JSON-LD for a post page. The post page renders the
 * whole thread, so the structured data describes the thread as one article:
 * canonical URL, root publish time, latest thread modification time.
 */
function buildPostJsonLd(
  c: Context<Env>,
  display: PostPageDisplayData,
  meta: { title: string; description?: string },
  canonicalHref: string,
  siteName: string,
): Record<string, unknown> {
  const { siteUrl, sitePathPrefix } = c.var.appConfig;
  const imageUrl = display.socialImage
    ? toAbsoluteAssetUrl(display.socialImage.url, siteUrl, sitePathPrefix)
    : undefined;
  return buildArticleJsonLd({
    headline: meta.title,
    description: meta.description,
    url: canonicalHref,
    datePublished: display.articlePublishedTime,
    dateModified: display.articleModifiedTime,
    imageUrl,
    authorName: siteName,
  });
}

async function renderPostWithTextPreview(
  c: Context<Env>,
  post: Post,
  autoOpen: TextPreviewAutoOpen,
) {
  // A post page's chrome lives in the post's own language view (its URL
  // carries no prefix, so `viewLang` can't say).
  const navDataPromise = getNavigationData(c, { languageScope: post.language });
  const display = await assemblePostPageDisplay(c, post, {
    isAuthenticated: true,
  });
  if (!display) {
    return c.notFound();
  }

  const navData = await navDataPromise;
  const meta = buildPostMeta(post, navData.siteName);
  const canonicalHref = buildPostCanonicalHref(
    display.postView,
    display.threadPostViews,
    c.var.appConfig.siteUrl,
  );

  // Use the attachment summary as the page title (for OG/link previews),
  // and pass the post title in the payload so the client can restore it
  // when the dialog closes.
  const pageTitle = autoOpen.attachmentTitle || meta.title;
  // Metadata only — the HTML content lives in the SSR dialog below.
  // JSON lives inside a <script>, so escape `<` / `>` to defuse any
  // attacker-controlled content that manages to land in post titles.
  const autoOpenMeta = JSON.stringify({
    shareHref: autoOpen.shareHref,
    postHref: autoOpen.postHref,
    postTitle: meta.title,
    mediaId: autoOpen.mediaId,
  })
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");

  return renderPublicPage(c, {
    page: "post",
    title: buildPageTitle(pageTitle, navData.siteName),
    description: meta.description,
    canonicalHref,
    socialImageUrl: display.socialImage?.url,
    socialImageAlt: display.socialImage?.alt,
    socialImageWidth: display.socialImage?.width,
    socialImageHeight: display.socialImage?.height,
    ogType: "article",
    articlePublishedTime: display.articlePublishedTime,
    articleModifiedTime: display.articleModifiedTime,
    jsonLd: buildPostJsonLd(c, display, meta, canonicalHref, navData.siteName),
    // An Unlisted post opens for anyone with its link, and stays out of
    // search engines even after someone posts that link in public.
    ...(post.visibility === "unlisted" ? { noindex: true } : {}),
    navData,
    composeContextLanguage: post.language,
    content: (
      <>
        <PostPage
          post={display.postView}
          threadPosts={display.threadPostViews}
        />
        {/* SSR dialog — visible immediately before JS loads. The
            text-preview-dialog--ssr modifier provides a CSS-based backdrop
            and scroll lock since ::backdrop only works with showModal().
            The Lit component adopts content and removes this on hydration. */}
        <dialog class="text-preview-dialog text-preview-dialog--ssr" open>
          <div class="text-preview-content">
            <div class="text-preview-toolbar">
              <div class="text-preview-btn" aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                >
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </div>
              <div class="text-preview-toolbar-actions" />
            </div>
            <div
              class="text-preview-body prose"
              dangerouslySetInnerHTML={{ __html: autoOpen.html }}
            />
          </div>
        </dialog>
        <script
          type="application/json"
          id="text-preview-autoopen"
          dangerouslySetInnerHTML={{ __html: autoOpenMeta }}
        />
      </>
    ),
  });
}

function canRenderDraftAboutEditor(
  c: Context<Env>,
  fullPath: string,
  post: Post,
): boolean {
  return (
    post.status === "draft" &&
    fullPath === ABOUT_PAGE_SLUG &&
    c.req.query("edit") === "1" &&
    c.var.isAuthenticated
  );
}

/**
 * Where each of a post's languages lives.
 *
 * A translated post is not the same URL in another language — it is a
 * different post with its own address — so both the `hreflang` alternates and
 * the language switcher are built from the translation group rather than from
 * the current path.
 *
 * `pathByLanguage` always contains the post itself, so the switcher marks the
 * language the reader is in even when nothing has been translated yet. The
 * alternates stay empty in that case: a lone self-referential `hreflang` says
 * nothing.
 *
 * @param c - Hono context
 * @param post - The post being rendered
 * @returns Head alternates and per-language destinations for the switcher
 */
async function buildTranslationLinks(
  c: Context<Env>,
  post: Post,
  canonicalAlias?: string | null,
): Promise<{
  alternates: LanguageAlternate[];
  pathByLanguage: Map<string, string>;
}> {
  const { siteUrl, sitePathPrefix } = c.var.appConfig;
  const pathByLanguage = new Map<string, string>();
  if (!post.language) return { alternates: [], pathByLanguage };

  // Only the versions a reader may find listed. A draft or private
  // translation answers the same URL with a 404, and an `hreflang` pointing
  // at a 404 is worse than no `hreflang` at all — the switcher then falls
  // back to that language's home, which is always somewhere real (§5). An
  // Unlisted translation opens, but linking it from every page of its group
  // would list it.
  const translations = post.translationGroupId
    ? await c.var.services.posts.listTranslations(post.threadId, {
        status: "published",
        listedForReader: true,
      })
    : [];
  const siblings = translations.filter(
    (other): other is Post & { language: string } => Boolean(other.language),
  );

  // Prefer each post's custom URL when it has one, the same way permalinks do,
  // so a link never points at a URL that immediately redirects. The post's
  // own is known when the caller loaded it with the post.
  const aliasIds = [
    ...(canonicalAlias === undefined ? [post.id] : []),
    ...siblings.map((other) => other.id),
  ];
  const aliasesMap =
    aliasIds.length > 0
      ? await c.var.services.paths.getPostAliases(aliasIds)
      : new Map<string, string[]>();
  if (canonicalAlias) aliasesMap.set(post.id, [canonicalAlias]);
  const pathFor = (target: Post) =>
    getPostPath(target.slug, aliasesMap.get(target.id)?.[0]);

  const group = [post as Post & { language: string }, ...siblings];
  for (const target of group) {
    pathByLanguage.set(target.language, pathFor(target));
  }

  const alternates =
    siblings.length > 0 && siteUrl
      ? group.map((target) => ({
          hreflang: target.language,
          href: toAbsoluteSiteUrl(pathFor(target), siteUrl, sitePathPrefix),
        }))
      : [];

  return { alternates, pathByLanguage };
}

async function renderPost(
  c: Context<Env>,
  post: Post,
  options: {
    allowDraft?: boolean;
    isPreview?: boolean;
    /** The post's canonical alias, when the caller loaded it with the post. */
    canonicalAlias?: string | null;
    /** Force Markdown output regardless of the Accept header (for `/{slug}.md`). */
    forceMarkdown?: boolean;
  } = {},
) {
  // A preview is the author looking at their own draft, not a page read.
  // Every post of a Thread renders the whole Thread, so each counts toward
  // the Thread, by its root's id, as its canonical URL points to the root.
  if (!options.isPreview) {
    c.set("viewTarget", { kind: "post", id: post.threadId });
  }

  // The chrome, the thread, and the translation links each need only the
  // post, so they load together. The chrome is scoped to the post's
  // language: a Japanese post's logo and nav lead into /ja, since the post
  // URL itself carries no language.
  const navDataPromise = getNavigationData(c, { languageScope: post.language });
  navDataPromise.catch(() => {});
  const wantRelated =
    !options.isPreview &&
    post.status === "published" &&
    shouldShowRelatedPosts(c.var.appConfig, c.var.isAuthenticated);
  const [display, { alternates, pathByLanguage }, relatedItems] =
    await Promise.all([
      assemblePostPageDisplay(c, post, {
        // Private-post access is validated before renderPost() is called.
        isAuthenticated: true,
        allowDraft: options.allowDraft,
        includeDraftThread: options.isPreview,
      }),
      buildTranslationLinks(c, post, options.canonicalAlias),
      wantRelated
        ? c.var.services.wander.getRelatedThreads({
            threadId: post.threadId,
            asAuthor: c.var.isAuthenticated,
            multilingualEnabled: c.var.appConfig.multilingualEnabled,
            language: post.language,
            timeZone: c.var.appConfig.timeZone,
            limit: 3,
          })
        : Promise.resolve([]),
    ]);
  if (!display) {
    return c.notFound();
  }

  const relatedDateFmt = new Intl.DateTimeFormat("en-US", {
    month: "short",
    year: "numeric",
    timeZone: c.var.appConfig.timeZone,
  });
  const relatedMediaCtx =
    relatedItems.length > 0 ? createMediaContext(c.var.appConfig) : null;
  const relatedPostViews = relatedItems.map((item) => {
    const safeUrl = item.url ? sanitizeUrl(item.url) : "";
    const linkDomain = safeUrl ? extractDisplayDomain(safeUrl) : null;
    return {
      threadId: item.threadId,
      href: toPublicPath(
        getPostPath(item.slug),
        c.var.appConfig.sitePathPrefix,
      ),
      format: item.format,
      dateLabel: relatedDateFmt.format(new Date(item.publishedAt * 1000)),
      title: item.title,
      summary: item.summary,
      excerpt: item.excerpt,
      quoteText: item.quoteText,
      linkDomain,
      previewIconUrl: relatedMediaCtx
        ? (resolvePreviewIconUrl(item.previewIconKey, relatedMediaCtx) ?? null)
        : null,
      isPrivate: item.isPrivate,
    };
  });
  const wanderLangBase = languageScopeBasePath(c, post.language);
  const wanderFromHref =
    relatedPostViews.length > 0 &&
    canViewWander(c.var.appConfig, c.var.isAuthenticated)
      ? `${toPublicPath(`${wanderLangBase}/wander`, c.var.appConfig.sitePathPrefix)}?from=${encodeURIComponent(post.threadId)}`
      : undefined;

  const navData = await navDataPromise;
  const meta = buildPostMeta(post, navData.siteName);

  // A post is rendered in its own language, whatever surface led here — this
  // drives `<html lang>`, screen-reader pronunciation, and the CJK font
  // profile (Simplified, Traditional, Japanese and Korean share code points
  // but not glyphs).
  if (post.language) c.set("lang", post.language);
  // The reader-facing half of the same data: a line under the post, so someone
  // who cannot read this language does not have to find the switcher.
  const translationLinks = [...pathByLanguage]
    .filter(([tag]) => tag !== post.language)
    .map(([tag, path]) => ({
      href: toPublicPath(path, c.var.appConfig.sitePathPrefix),
      label: getOrBuildEntry(tag).native,
      lang: tag,
    }));
  const postView =
    options.isPreview && display.postView.status === "draft"
      ? {
          ...display.postView,
          permalink: toPublicPath(
            `/preview/${display.postView.slug}`,
            c.var.appConfig.sitePathPrefix,
          ),
        }
      : display.postView;
  const threadPostViews = options.isPreview
    ? display.threadPostViews?.map((threadPost) =>
        threadPost.status === "draft"
          ? {
              ...threadPost,
              permalink: toPublicPath(
                `/preview/${threadPost.slug}`,
                c.var.appConfig.sitePathPrefix,
              ),
            }
          : threadPost,
      )
    : display.threadPostViews;
  const previewTitle = options.isPreview
    ? getI18n(c)._(
        msg({
          message: "Draft preview",
          comment: "@context: Browser title prefix for a draft preview page",
        }),
      )
    : null;
  const canonicalHref = buildPostCanonicalHref(
    display.postView,
    display.threadPostViews,
    c.var.appConfig.siteUrl,
  );
  const markdownHref =
    post.status === "published" && !options.isPreview
      ? toMarkdownHref(
          display.postView.permalink,
          c.var.appConfig.sitePathPrefix,
        )
      : undefined;

  if (options.forceMarkdown || (!options.isPreview && wantsMarkdown(c))) {
    const md = renderPostThreadMarkdown({
      postView: display.postView,
      threadPostViews: display.threadPostViews,
      siteName: navData.siteName,
      siteUrl: c.var.appConfig.siteUrl,
      sitePathPrefix: c.var.appConfig.sitePathPrefix,
      canonicalHref,
      articlePublishedTime: display.articlePublishedTime,
      articleModifiedTime: display.articleModifiedTime,
      alternateLanguages: alternates,
    });
    return markdownResponse(c, md, {
      canonicalHref,
      noindex: post.visibility === "unlisted" || post.visibility === "private",
    });
  }

  const draftEditHref = `${toPublicPath(
    `/preview/${post.slug}`,
    c.var.appConfig.sitePathPrefix,
  )}?edit=1`;

  return renderPublicPage(c, {
    page: "post",
    title: previewTitle
      ? buildPageTitle(previewTitle, meta.title, navData.siteName)
      : buildPageTitle(meta.title, navData.siteName),
    description: meta.description,
    ...(alternates.length > 0 ? { alternateLanguages: alternates } : {}),
    ...(markdownHref ? { markdownHref } : {}),
    // "Take me to this language's site": the translation when one exists, and
    // that language's home page when it does not (§5).
    languageSwitcher: buildLanguageSwitcher(c, {
      hrefByLanguage: pathByLanguage,
      fallbackPath: "/",
      ...(post.language ? { currentLang: post.language } : {}),
    }),
    ...(post.status === "published"
      ? {
          canonicalHref,
          socialImageUrl: display.socialImage?.url,
          socialImageAlt: display.socialImage?.alt,
          socialImageWidth: display.socialImage?.width,
          socialImageHeight: display.socialImage?.height,
          ogType: "article" as const,
          articlePublishedTime: display.articlePublishedTime,
          articleModifiedTime: display.articleModifiedTime,
          jsonLd: buildPostJsonLd(
            c,
            display,
            meta,
            canonicalHref,
            navData.siteName,
          ),
        }
      : {}),
    navData,
    composeContextLanguage: post.language,
    // An Unlisted post opens for anyone with its link, and stays out of
    // search engines even after someone posts that link in public.
    ...(post.visibility === "unlisted" ? { noindex: true } : {}),
    ...(options.isPreview
      ? {
          pageChrome: <DraftPreviewBar editHref={draftEditHref} />,
          noindex: true,
        }
      : {}),
    content: (
      <PostPage
        post={postView}
        threadPosts={threadPostViews}
        isPreview={options.isPreview}
        translations={translationLinks}
        relatedPosts={relatedPostViews}
        wanderFromHref={wanderFromHref}
      />
    ),
  });
}

pageRoutes.get("/preview/:slug", requireAuth(), async (c) => {
  const post = await c.var.services.posts.getBySlug(c.req.param("slug"));
  if (!post) return c.notFound();

  if (post.status === "published") {
    return c.redirect(
      toPublicPath(`/${post.slug}`, c.var.appConfig.sitePathPrefix),
    );
  }

  c.header("Cache-Control", "private, no-store");
  c.header("X-Robots-Tag", "noindex, nofollow");
  return renderPost(c, post, { allowDraft: true, isPreview: true });
});

/**
 * Resolve a stored path, reusing the lookup the stored-redirect middleware
 * already made for this request's own address.
 *
 * Only that one address is reusable: a `/feed` suffix or a text deep link asks
 * about a different path, and a language view strips its prefix before asking,
 * so the stored form is compared rather than assumed.
 *
 * @param c - Hono context
 * @param storedPath - Registry path form, without a leading slash
 * @returns The resolved record, or null when nothing is registered there
 */
async function resolveStoredPath(
  c: Context<Env>,
  storedPath: string,
): Promise<ResolvedPath | null> {
  const lookup = c.var.pathLookup;
  if (lookup && lookup.path === normalizePath(storedPath)) {
    return lookup.record;
  }
  return c.var.services.paths.resolve(storedPath);
}

/**
 * Resolve a path through the path registry: posts, collections, their aliases,
 * archive URLs, stored redirects, and text-attachment deep links.
 *
 * Serves both the root namespace and every language view. A language view
 * resolves the same rows — the prefix is stripped first — but a post reached
 * that way redirects to its one canonical address, because a post's URL never
 * encodes a language.
 *
 * @param c - Hono context
 * @returns The resolved page, a redirect, or 404
 */
export async function renderRegisteredPath(c: Context<Env>): Promise<Response> {
  const fullPath = viewRelativePath(c).slice(1); // Remove leading /
  if (!fullPath) return c.notFound();
  const sitePathPrefix = c.var.appConfig.sitePathPrefix;
  // Posts keep one language-neutral address; every other surface stays inside
  // the view the reader is browsing.
  const inLanguageView = isPrefixedLanguageView(c);

  // Explicit application routes are registered before this catch-all. Any
  // unmatched path under a reserved prefix is therefore an application 404,
  // never a legacy alias or redirect from path_registry.
  if (isReservedPath(fullPath)) return c.notFound();

  // Stored redirects outrank the normal post/collection/deep-link resolvers,
  // but can never shadow an explicit or reserved application route.
  const resolved = await resolveStoredPath(c, fullPath);
  if (resolved?.kind === "redirect" && resolved.redirectToPath) {
    const target = redirectTargetHref(resolved.redirectToPath);
    // Follow a redirect on the site within the current view; the hop that
    // lands on a post then applies the canonical-address rule below. One off
    // the site goes where it says.
    return c.redirect(
      isFullUrl(target)
        ? target
        : withRequestQuery(toViewPath(c, target), c.req.url),
      resolved.redirectType ?? 301,
    );
  }

  if (fullPath.endsWith("/feed")) {
    const collectionPath = fullPath.slice(0, -"/feed".length);
    if (!collectionPath) return c.notFound();

    const resolvedCollection =
      await c.var.services.paths.resolve(collectionPath);

    if (resolvedCollection?.smartCollectionId) {
      const smartCollection = await c.var.services.smartCollections.getById(
        resolvedCollection.smartCollectionId,
      );
      if (!smartCollection) return c.notFound();

      const result = await renderSmartCollectionFeed(c, smartCollection.slug);
      return result ?? c.notFound();
    }

    if (resolvedCollection?.collectionId) {
      const collection = await c.var.services.collections.getById(
        resolvedCollection.collectionId,
      );
      if (!collection) return c.notFound();

      if (resolvedCollection.kind === "slug") {
        const alias = await c.var.services.customUrls.getByTarget(
          "collection",
          collection.id,
        );
        if (alias) {
          return c.redirect(
            withRequestQuery(toViewPath(c, `/${alias.path}/feed`), c.req.url),
            301,
          );
        }

        const result = await renderCollectionFeed(c, collection.slug);
        return result ?? c.notFound();
      }

      if (resolvedCollection.kind === "alias") {
        const result = await renderCollectionFeed(
          c,
          collection.slug,
          `/${resolvedCollection.path}/feed`,
        );
        return result ?? c.notFound();
      }
    }
  }

  // Text attachment deep-link: /{post-slug}/text/{media-id}
  const textMatch = fullPath.match(/^(.+)\/text\/([a-zA-Z0-9_-]+)$/);
  if (textMatch) {
    const slugPart = textMatch[1] ?? "";
    const mediaId = textMatch[2] ?? "";
    if (!slugPart || !mediaId) return c.notFound();
    const resolvedPost = await c.var.services.paths.resolve(slugPart);

    if (resolvedPost?.postId) {
      const loaded = await c.var.services.posts.getWithCanonicalAlias(
        resolvedPost.postId,
      );
      const post = loaded?.post;
      if (!post || post.status === "draft") return c.notFound();

      if (post.visibility === "private" && !c.var.isAuthenticated) {
        return c.notFound();
      }

      // Redirect slug → alias if one exists (same pattern as post pages)
      if (resolvedPost.kind === "slug" && loaded.canonicalAlias) {
        return c.redirect(
          withRequestQuery(
            toPublicPath(
              `${loaded.canonicalAlias}/text/${mediaId}`,
              sitePathPrefix,
            ),
            c.req.url,
          ),
          301,
        );
      }

      // A text attachment belongs to a post, so it inherits that post's single
      // canonical address rather than existing once per language view.
      if (inLanguageView) {
        return c.redirect(
          withRequestQuery(
            toPublicPath(`/${fullPath}`, sitePathPrefix),
            c.req.url,
          ),
          301,
        );
      }

      // The file must belong to this post; the service applies the rest of
      // the rule the preview dialog's `/_/text/{id}` shares.
      const attachment = await c.var.services.textAttachments.readForViewer(
        mediaId,
        { isAuthenticated: c.var.isAuthenticated, postId: post.id },
        c.var.storage ?? null,
      );
      if (!attachment) return c.notFound();

      const postPermalink = toPublicPath(
        resolvedPost.path ? `/${resolvedPost.path}` : `/${post.slug}`,
        sitePathPrefix,
      );

      // Render the parent post page with auto-open data for the text preview dialog
      return renderPostWithTextPreview(c, post, {
        html: attachment.html,
        shareHref: c.req.path,
        postHref: postPermalink,
        attachmentTitle: attachment.media.summary ?? "",
        mediaId: attachment.media.id,
      });
    }
  }

  let effectivePath = fullPath;
  let effectiveResolved = resolved;
  let forceMarkdown = false;

  // Serve `/llms.txt` when no custom URL already owns it (compatibility rule:
  // a new top-level path never shadows existing author content).
  if (!effectiveResolved && !inLanguageView && fullPath === "llms.txt") {
    return renderLlmsTxtResponse(c);
  }

  if (!effectiveResolved && fullPath.endsWith(".md")) {
    const stripped = fullPath.slice(0, -3);
    if (!stripped) return c.notFound();

    // Static reader surfaces as explicit `.md` documents, respecting any
    // user-created custom URL with the same name (already checked above).
    if (stripped === "latest") {
      return renderHomePage(c, { forceMarkdown: true });
    }
    if (stripped === "featured") {
      return renderFeaturedPage(c, { forceMarkdown: true });
    }
    if (stripped === "archive") {
      return renderArchiveRoute(c, { forceMarkdown: true });
    }
    if (stripped === "collections") {
      return renderCollectionsDirectory(c, { forceMarkdown: true });
    }

    const strippedResolved = await c.var.services.paths.resolve(stripped);
    if (strippedResolved) {
      effectivePath = stripped;
      effectiveResolved = strippedResolved;
      forceMarkdown = true;
    }
  }

  if (!effectiveResolved) return c.notFound();

  const mdSuffix = forceMarkdown ? ".md" : "";

  if (
    effectiveResolved.kind === "redirect" &&
    effectiveResolved.redirectToPath
  ) {
    const target = redirectTargetHref(effectiveResolved.redirectToPath);
    return c.redirect(
      isFullUrl(target)
        ? target
        : withRequestQuery(toViewPath(c, `${target}${mdSuffix}`), c.req.url),
      effectiveResolved.redirectType ?? 301,
    );
  }

  if (effectiveResolved.kind === "archive" && effectiveResolved.archiveQuery) {
    const overrides = Object.fromEntries(
      new URLSearchParams(effectiveResolved.archiveQuery),
    );
    return renderArchivePage(c, overrides, { forceMarkdown });
  }

  if (effectiveResolved.postId) {
    const loaded = await c.var.services.posts.getWithCanonicalAlias(
      effectiveResolved.postId,
    );
    const post = loaded?.post;
    if (!post) return c.notFound();

    const allowDraft =
      !forceMarkdown && canRenderDraftAboutEditor(c, effectivePath, post);
    if (post.status === "draft" && !allowDraft) return c.notFound();

    if (post.visibility === "private" && !c.var.isAuthenticated) {
      return c.notFound();
    }

    // One address per post: its first custom URL, or its slug. Anything
    // else that reached it — the slug when there is a custom URL, a later
    // custom URL, a different letter case, a language prefix — is only a way
    // in and redirects there.
    const canonicalPath = getPostPath(post.slug, loaded.canonicalAlias);
    if (inLanguageView || canonicalPath !== `/${effectivePath}`) {
      return c.redirect(
        withRequestQuery(
          toPublicPath(`${canonicalPath}${mdSuffix}`, sitePathPrefix),
          c.req.url,
        ),
        301,
      );
    }

    return renderPost(c, post, {
      allowDraft,
      canonicalAlias: loaded.canonicalAlias,
      forceMarkdown,
    });
  }

  if (effectiveResolved.smartCollectionId) {
    const smartCollection = await c.var.services.smartCollections.getById(
      effectiveResolved.smartCollectionId,
    );
    if (!smartCollection) return c.notFound();
    if (effectivePath !== smartCollection.slug) {
      return c.redirect(
        withRequestQuery(
          toViewPath(c, `/${smartCollection.slug}${mdSuffix}`),
          c.req.url,
        ),
        301,
      );
    }

    const result = await renderSmartCollectionPage(c, smartCollection.slug, {
      forceMarkdown,
    });
    return result ?? c.notFound();
  }

  if (effectiveResolved.collectionId) {
    const loaded = await c.var.services.collections.getWithCanonicalAlias(
      effectiveResolved.collectionId,
    );
    if (!loaded) return c.notFound();
    const { collection, canonicalAlias } = loaded;

    // One address per collection, as for a post: its first custom URL, or
    // its slug. Any other way in redirects there, within the language view.
    const canonicalPath = canonicalAlias ?? collection.slug;
    if (effectivePath !== canonicalPath) {
      return c.redirect(
        withRequestQuery(
          toViewPath(c, `/${canonicalPath}${mdSuffix}`),
          c.req.url,
        ),
        301,
      );
    }

    // Loaded and checked here, so the page does not look the slug up again.
    const result = await renderCollectionPage(
      c,
      {
        collections: [collection],
        slugs: [collection.slug],
        slugExpression: collection.slug,
      },
      canonicalAlias ? `/${canonicalAlias}` : undefined,
      { forceMarkdown },
    );
    return result ?? c.notFound();
  }

  return c.notFound();
}

// Catch-all for path-registry backed post URLs, aliases, and redirects
pageRoutes.get("/*", renderRegisteredPath);
