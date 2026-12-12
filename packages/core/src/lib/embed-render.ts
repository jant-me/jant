/**
 * Embed Server Renderer
 *
 * Turns a `ResolvedEmbed` into the published HTML. The output is a
 * `<figure class="tiptap-embed-figure">` containing the iframe wrapped in an
 * aspect-ratio container. A `<noscript>`-style fallback link is always
 * included so RSS-stripped versions and JS-disabled visitors still see the
 * source URL.
 *
 * The same shape is also produced by `renderEmbedFromAttrs` when called
 * from `tiptap-render.ts` against persisted node attrs — old posts keep
 * rendering even if a provider entry is later removed, because attrs hold
 * the resolved `src` directly.
 *
 * A script-widget provider (X posts) renders the provider's own embed markup
 * in the frame instead of an iframe. Its fallback link sits inside that
 * markup, so the widget's script replaces it once the post loads, and feeds
 * and script-less visitors keep the link.
 */

import { escapeHtml } from "./html.js";
import {
  resolveEmbedFromAttrs,
  type EmbedNodeAttrs,
  type ResolvedEmbed,
} from "./embed-providers.js";
import { sanitizeUrl } from "./url.js";

function buildIframeHtml(embed: ResolvedEmbed): string {
  const safeSrc = escapeHtml(sanitizeUrl(embed.src));
  if (!safeSrc) return "";

  const sandbox = ` sandbox="${escapeHtml(embed.sandbox)}"`;
  const allowAttr = embed.allow ? ` allow="${escapeHtml(embed.allow)}"` : "";
  const titleAttr = ` title="${escapeHtml(embed.providerName)} embed"`;
  const loading = ` loading="lazy"`;
  const referrer = ` referrerpolicy="strict-origin-when-cross-origin"`;
  const allowFs = ` allowfullscreen`;

  return `<iframe src="${safeSrc}"${titleAttr}${sandbox}${allowAttr}${loading}${referrer}${allowFs}></iframe>`;
}

function wrapperAttrs(embed: ResolvedEmbed): string {
  const orientation =
    embed.orientation === "portrait"
      ? "portrait"
      : embed.orientation === "square"
        ? "square"
        : embed.orientation === "auto"
          ? "auto"
          : "landscape";
  const styleParts: string[] = [];
  if (embed.heightPx && embed.heightPx > 0) {
    styleParts.push(`--tiptap-embed-height:${Math.round(embed.heightPx)}px`);
  }
  const styleAttr =
    styleParts.length > 0 ? ` style="${escapeHtml(styleParts.join(";"))}"` : "";
  return ` data-orientation="${escapeHtml(orientation)}"${styleAttr}`;
}

function buildFallbackLink(href: string, label: string): string {
  const safeHref = escapeHtml(sanitizeUrl(href));
  if (!safeHref) return "";
  return `<a class="tiptap-embed-fallback" href="${safeHref}" target="_blank" rel="noopener noreferrer">${escapeHtml(label)} →</a>`;
}

/**
 * X's embed markup, as its publish tool emits it, minus the inline script
 * (`client/x-embeds.ts` loads `widgets.js` once per page). `data-dnt` opts
 * the widget out of X's personalization tracking. The link inside is all a
 * reader sees when the script is blocked, so it names the post
 * (`x.com/jack/status/20`) rather than only the provider.
 */
function buildXPostHtml(embed: ResolvedEmbed): string {
  let label = embed.providerName;
  try {
    label = `x.com${new URL(embed.src).pathname}`;
  } catch {
    // A malformed persisted src falls back to the provider name.
  }
  const link = buildFallbackLink(embed.src, label);
  if (!link) return "";
  return `<blockquote class="twitter-tweet" data-dnt="true">${link}</blockquote>`;
}

/**
 * Render a fully-resolved embed (provider already known) to published HTML.
 */
export function renderEmbedFigure(
  embed: ResolvedEmbed,
  caption?: string,
): string {
  let frame: string;
  let fallback: string;
  if (embed.widget?.kind === "x-post") {
    frame = buildXPostHtml(embed);
    fallback = "";
  } else {
    frame = buildIframeHtml(embed);
    fallback = buildFallbackLink(embed.url || embed.src, embed.providerName);
  }
  if (!frame) return "";

  const provider = escapeHtml(embed.provider);
  const captionHtml = caption?.trim()
    ? `<figcaption>${escapeHtml(caption.trim())}</figcaption>`
    : "";

  return (
    `<figure class="tiptap-embed-figure" data-provider="${provider}"${wrapperAttrs(embed)}>` +
    `<div class="tiptap-embed-frame">${frame}</div>` +
    fallback +
    captionHtml +
    `</figure>`
  );
}

/**
 * Render an `embed` TipTap node from its persisted attrs, resolved by
 * `resolveEmbedFromAttrs`.
 */
export function renderEmbedFromAttrs(
  attrs: Record<string, unknown> | undefined,
): string {
  const safe = (attrs ?? {}) as EmbedNodeAttrs;
  const embed = resolveEmbedFromAttrs(safe);

  if (!embed) {
    const url = typeof safe.url === "string" ? safe.url : "";
    if (!url) return "";
    const safeHref = escapeHtml(sanitizeUrl(url));
    if (!safeHref) return "";
    return `<p class="tiptap-embed-fallback"><a href="${safeHref}" target="_blank" rel="noopener noreferrer">${safeHref}</a></p>`;
  }

  return renderEmbedFigure(
    embed,
    typeof safe.caption === "string" ? safe.caption : "",
  );
}
