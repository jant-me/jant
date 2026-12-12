/**
 * Content Security Policy Builder
 *
 * Pure function that takes the request path and Jant's runtime context, and
 * returns the CSP directives. Extracted from the middleware so it can be
 * unit-tested without mocking Hono.
 *
 * Design rationale (Jant-specific):
 *
 *   - **Public pages** allow `frame-src`, `script-src`, `style-src`,
 *     `font-src`, and `connect-src` to load from any `https:` source. The site
 *     author is the only content source — there is no UGC, no untrusted
 *     writer, no public composer. Locking these down would block legitimate
 *     embeds (YouTube, Letterbird, analytics), giscus's stylesheet, and
 *     Google Fonts, and deliver no security benefit Jant doesn't already get
 *     from being single-author. This matches Ghost/WordPress/Bear precedent.
 *
 *   - **Authoring/auth/API routes** (FRAME_PROTECTED_PATH_PREFIXES) keep the
 *     tight policy: only same-origin scripts, styles, fonts, and fetches, and
 *     `frame-ancestors 'none'`. No third-party code runs in the document that
 *     holds the settings forms and the author's session.
 *
 *     They do allow `https:` frames, because the editor previews embeds
 *     (YouTube, X posts, …) as the provider's own iframe. A cross-origin frame
 *     runs in its own origin: it cannot read the page, its cookies, or its
 *     DOM, and the editor's `sandbox` attribute keeps it from navigating the
 *     page. What the strict policy guards — script in the author's
 *     document — stays guarded by `script-src`.
 */

export interface CspBuildInput {
  path: string;
  isFrameProtected: boolean;
  /** Origin extracted from `ASSET_BASE_URL`, or null. */
  assetOrigin: string | null;
  /** Direct-upload connect-src origins (S3 endpoint, virtual-hosted bucket). */
  uploadConnectSources: string[];
  /** True in `vite dev` so we add `ws:` to connect-src. */
  isDev: boolean;
  /**
   * Add `'unsafe-inline'` to script-src so author-pasted inline `<script>`
   * blocks in customHeadHtml / customBodyEndHtml can execute. Should only be
   * set on public (non-frame-protected) pages, and only when the author has
   * actually configured code injection — see `secureHeadersMiddleware`.
   */
  allowInlineScript?: boolean;
}

export interface ContentSecurityPolicyDirectives {
  defaultSrc: string[];
  scriptSrc: string[];
  styleSrc: string[];
  imgSrc: string[];
  mediaSrc: string[];
  fontSrc: string[];
  connectSrc: string[];
  frameSrc: string[];
  objectSrc: string[];
  baseUri: string[];
  formAction: string[];
  frameAncestors?: string[];
}

function appendUnique(sources: string[], value: string | null): void {
  if (!value || sources.includes(value)) return;
  sources.push(value);
}

export function buildCspDirectives(
  input: CspBuildInput,
): ContentSecurityPolicyDirectives {
  const {
    isFrameProtected,
    assetOrigin,
    uploadConnectSources,
    isDev,
    allowInlineScript,
  } = input;

  // Base script-src: same-origin, Datastar's `unsafe-eval` for data-on-* /
  // data-signals expressions, blob: for media workers (heic-to, mediabunny,
  // the inline image worker).
  const scriptSrc = ["'self'", "'unsafe-eval'", "blob:"];
  if (allowInlineScript) scriptSrc.push("'unsafe-inline'");
  appendUnique(scriptSrc, assetOrigin);

  const styleSrc = ["'self'", "'unsafe-inline'"];
  appendUnique(styleSrc, assetOrigin);

  const fontSrc = ["'self'"];
  appendUnique(fontSrc, assetOrigin);

  const connectSrc = isDev ? ["'self'", "ws:"] : ["'self'"];
  for (const src of uploadConnectSources) appendUnique(connectSrc, src);

  // Every page may frame https pages: public pages for published embeds,
  // authoring pages for the editor's embed previews. Only public pages also
  // allow third-party scripts, stylesheets, fonts, and fetch endpoints, for
  // embeds and code-injection HTML. Admin pages stay tight.
  const frameSrc = ["'self'", "https:"];
  if (!isFrameProtected) {
    appendUnique(scriptSrc, "https:");
    appendUnique(styleSrc, "https:");
    appendUnique(fontSrc, "https:");
    appendUnique(connectSrc, "https:");
  }

  const directives: ContentSecurityPolicyDirectives = {
    defaultSrc: ["'self'"],
    scriptSrc,
    styleSrc,
    imgSrc: ["'self'", "data:", "blob:", "https:", "http:"],
    mediaSrc: ["'self'", "data:", "blob:", "https:", "http:"],
    fontSrc,
    connectSrc,
    frameSrc,
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"],
  };

  if (isFrameProtected) directives.frameAncestors = ["'none'"];

  return directives;
}
