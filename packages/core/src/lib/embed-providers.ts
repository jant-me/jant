/**
 * Embed Provider Registry
 *
 * Hand-rolled URL-pattern matching for oEmbed-style third-party embeds.
 * Synchronous, no network calls — each entry declares a regex and a builder
 * that returns normalized iframe attrs plus any CSP sources the provider
 * needs. Unknown HTTPS URLs fall back to a sandboxed generic iframe.
 *
 * Why hand-rolled instead of fetching oembed.com's provider list:
 *   - most providers need sandbox/allow/aspect-ratio tuning the JSON list
 *     doesn't give us
 *   - network calls from Workers to third parties add latency and failure modes
 *   - the allowlist doubles as our CSP input — curated is safer
 *
 * To add a provider: append an entry to PROVIDERS. The first entry whose
 * regex matches wins.
 *
 * Most providers are iframes. A provider whose official embed is a script
 * widget instead (X posts) sets `widget`: the published page renders the
 * provider's own markup, and a client loader runs the provider's script.
 * The editor never runs that script; `getEmbedPreviewFrame` gives it the
 * iframe the script would have created.
 */

import { sanitizeUrl } from "./url.js";

/**
 * Orientation hint for the rendered iframe wrapper.
 * `landscape` → 16:9; `portrait` → 9:16 (YouTube Shorts etc.);
 * `square` → 1:1; `auto` → provider-defined CSS, no aspect-ratio wrapper.
 */
export type EmbedOrientation = "landscape" | "portrait" | "square" | "auto";

/**
 * A provider whose official embed is markup upgraded by the provider's own
 * script rather than an iframe we point at. `x-post` is X's
 * `blockquote.twitter-tweet`, upgraded by `widgets.js`.
 */
export interface EmbedWidget {
  kind: "x-post";
  /** The X post id. */
  postId: string;
}

export interface ResolvedEmbed {
  /** Provider id (e.g. "youtube"). Used for display + analytics. */
  provider: string;
  /** Human-readable provider name shown in the editor placeholder. */
  providerName: string;
  /**
   * The final iframe `src`. Always absolute https. For a `widget` embed, the
   * canonical page URL the widget's markup links to.
   */
  src: string;
  /** Original URL the author pasted — kept for round-trip + noscript fallback. */
  url: string;
  /** Aspect ratio for the responsive wrapper. */
  orientation: EmbedOrientation;
  /**
   * Explicit height override in px. Only used for providers whose content
   * doesn't have a meaningful aspect ratio (Bandcamp, CodePen).
   */
  heightPx?: number;
  /** `sandbox` attribute value. */
  sandbox: string;
  /** `allow` attribute value (feature-policy). */
  allow?: string;
  /** CSP `frame-src` origins this provider needs. */
  cspFrameSrc: string[];
  /** CSP `script-src` origins this provider needs (for widgets.js etc.). */
  cspScriptSrc: string[];
  /** Set when the embed is a script widget instead of an iframe. */
  widget?: EmbedWidget;
}

interface ProviderMatcher {
  id: string;
  name: string;
  pattern: RegExp;
  build(match: RegExpMatchArray, url: URL): ResolvedEmbed | null;
}

const YOUTUBE_ORIGINS = ["https://www.youtube-nocookie.com"];
const VIMEO_ORIGINS = ["https://player.vimeo.com"];
const SPOTIFY_ORIGINS = ["https://open.spotify.com"];
const BANDCAMP_ORIGINS = ["https://bandcamp.com"];
const CODEPEN_ORIGINS = ["https://codepen.io"];
const X_ORIGINS = ["https://platform.twitter.com"];
/** The page `widgets.js` frames for one X post. */
const X_POST_FRAME_URL = "https://platform.twitter.com/embed/Tweet.html";

const DEFAULT_SANDBOX = "allow-scripts allow-same-origin allow-popups";
const MEDIA_SANDBOX =
  "allow-scripts allow-same-origin allow-popups allow-presentation";

function youtube(id: string, shorts: boolean, start?: number): ResolvedEmbed {
  const qs = start && start > 0 ? `?start=${start}` : "";
  return {
    provider: "youtube",
    providerName: "YouTube",
    src: `https://www.youtube-nocookie.com/embed/${id}${qs}`,
    url: "",
    orientation: shorts ? "portrait" : "landscape",
    sandbox: MEDIA_SANDBOX,
    allow:
      "accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share",
    cspFrameSrc: YOUTUBE_ORIGINS,
    cspScriptSrc: [],
  };
}

function parseStartSeconds(raw: string | null): number | undefined {
  if (!raw) return undefined;
  // Bare integer (e.g. `t=42`). Use a strict digit check so we don't match
  // the leading number of a compound value like `1m30s`.
  if (/^\d+$/.test(raw)) {
    const asInt = Number.parseInt(raw, 10);
    return Number.isFinite(asInt) && asInt > 0 ? asInt : undefined;
  }
  // Compound form `t=1h2m3s` (any subset; trailing `s` optional).
  const match = raw.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (!match) return undefined;
  const h = Number.parseInt(match[1] ?? "0", 10) || 0;
  const m = Number.parseInt(match[2] ?? "0", 10) || 0;
  const s = Number.parseInt(match[3] ?? "0", 10) || 0;
  const total = h * 3600 + m * 60 + s;
  return total > 0 ? total : undefined;
}

const PROVIDERS: ProviderMatcher[] = [
  // YouTube: watch URL
  {
    id: "youtube",
    name: "YouTube",
    pattern:
      /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/watch\?(?=[^#]*v=([\w-]{6,}))/i,
    build: (m, url) => {
      const id = m[1];
      if (!id) return null;
      const start = parseStartSeconds(url.searchParams.get("t"));
      return youtube(id, false, start);
    },
  },
  // YouTube: shorts
  {
    id: "youtube",
    name: "YouTube",
    pattern:
      /^(?:https?:\/\/)?(?:www\.|m\.)?youtube\.com\/shorts\/([\w-]{6,})/i,
    build: (m) => (m[1] ? youtube(m[1], true) : null),
  },
  // YouTube: youtu.be short link
  {
    id: "youtube",
    name: "YouTube",
    pattern: /^(?:https?:\/\/)?youtu\.be\/([\w-]{6,})/i,
    build: (m, url) => {
      const id = m[1];
      if (!id) return null;
      const start = parseStartSeconds(url.searchParams.get("t"));
      return youtube(id, false, start);
    },
  },
  // Vimeo
  {
    id: "vimeo",
    name: "Vimeo",
    pattern: /^(?:https?:\/\/)?(?:www\.)?vimeo\.com\/(\d+)(?:\/(\w+))?/i,
    build: (m) => {
      const id = m[1];
      const hash = m[2];
      const suffix = hash ? `?h=${hash}` : "";
      return {
        provider: "vimeo",
        providerName: "Vimeo",
        src: `https://player.vimeo.com/video/${id}${suffix}`,
        url: "",
        orientation: "landscape",
        sandbox: MEDIA_SANDBOX,
        allow: "autoplay; fullscreen; picture-in-picture",
        cspFrameSrc: VIMEO_ORIGINS,
        cspScriptSrc: [],
      };
    },
  },
  // Spotify — open.spotify.com/{type}/{id}
  {
    id: "spotify",
    name: "Spotify",
    pattern:
      /^(?:https?:\/\/)?open\.spotify\.com\/(track|album|playlist|episode|show)\/([\w-]+)/i,
    build: (m) => {
      const type = m[1];
      const id = m[2];
      return {
        provider: "spotify",
        providerName: "Spotify",
        src: `https://open.spotify.com/embed/${type}/${id}`,
        url: "",
        orientation: "auto",
        heightPx: type === "track" || type === "episode" ? 152 : 352,
        sandbox: MEDIA_SANDBOX,
        allow:
          "autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture",
        cspFrameSrc: SPOTIFY_ORIGINS,
        cspScriptSrc: [],
      };
    },
  },
  // Bandcamp — match track/album links of the form
  // https://{artist}.bandcamp.com/{track|album}/{slug}
  // The embed URL uses IDs which we can't derive from the public URL without
  // scraping. We fall back to bandcamp's generic URL-based embed, which works
  // via their "link your page" player and accepts album/track URLs directly.
  {
    id: "bandcamp",
    name: "Bandcamp",
    pattern:
      /^(?:https?:\/\/)?([a-z0-9-]+)\.bandcamp\.com\/(track|album)\/([\w-]+)/i,
    build: (_m, url) => {
      const encoded = encodeURIComponent(url.toString());
      return {
        provider: "bandcamp",
        providerName: "Bandcamp",
        src: `https://bandcamp.com/EmbeddedPlayer/v=2/linkcol=0687f5/tracklist=false/artwork=small/url=${encoded}`,
        url: "",
        orientation: "auto",
        heightPx: 120,
        sandbox: MEDIA_SANDBOX,
        cspFrameSrc: BANDCAMP_ORIGINS,
        cspScriptSrc: [],
      };
    },
  },
  // CodePen — codepen.io/{user}/pen/{id}
  {
    id: "codepen",
    name: "CodePen",
    pattern:
      /^(?:https?:\/\/)?codepen\.io\/([\w-]+)\/(?:pen|full|details)\/([\w-]+)/i,
    build: (m) => {
      const user = m[1];
      const id = m[2];
      return {
        provider: "codepen",
        providerName: "CodePen",
        src: `https://codepen.io/${user}/embed/${id}?default-tab=result&theme-id=default`,
        url: "",
        orientation: "auto",
        heightPx: 420,
        sandbox: DEFAULT_SANDBOX,
        cspFrameSrc: CODEPEN_ORIGINS,
        cspScriptSrc: [],
      };
    },
  },
  // X (Twitter) posts — {x,twitter}.com/{user}/status/{id}, plus the
  // user-less `/i/web/status/{id}` and `/i/status/{id}` share forms.
  {
    id: "x",
    name: "X",
    pattern:
      /^(?:https?:\/\/)?(?:www\.|mobile\.)?(?:x|twitter)\.com\/(?:i\/web|i|(\w{1,15}))\/status(?:es)?\/(\d+)/i,
    build: (m) => {
      const user = m[1] ?? "i";
      const id = m[2];
      if (!id) return null;
      return {
        provider: "x",
        providerName: "X",
        // widgets.js reads the post id from this link. The twitter.com form
        // is the one X's own publish tool still emits.
        src: `https://twitter.com/${user}/status/${id}`,
        url: "",
        orientation: "auto",
        sandbox: "",
        cspFrameSrc: X_ORIGINS,
        cspScriptSrc: X_ORIGINS,
        widget: { kind: "x-post", postId: id },
      };
    },
  },
];

/**
 * Resolve a raw URL into an embed descriptor. Returns `null` if the URL is
 * not a valid HTTPS/HTTP URL.
 *
 * Unknown-but-valid HTTPS URLs get a sandboxed generic iframe fallback so
 * the author can drop any embeddable page without us knowing about it.
 *
 * @param rawUrl - URL pasted or typed by the author
 * @returns ResolvedEmbed or null
 */
export function resolveEmbed(rawUrl: string): ResolvedEmbed | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let url: URL;
  try {
    // Require absolute http/https; relative URLs are never embeddable.
    url = new URL(trimmed.startsWith("http") ? trimmed : `https://${trimmed}`);
  } catch {
    return null;
  }

  if (url.protocol !== "https:" && url.protocol !== "http:") return null;

  for (const provider of PROVIDERS) {
    const match = trimmed.match(provider.pattern);
    if (match) {
      const resolved = provider.build(match, url);
      if (resolved) return { ...resolved, url: trimmed };
    }
  }

  // Generic iframe fallback — only allow https origins so we don't embed
  // insecure pages inside secure ones.
  if (url.protocol !== "https:") return null;

  return {
    provider: "iframe",
    providerName: url.hostname,
    src: url.toString(),
    url: trimmed,
    orientation: "landscape",
    sandbox: DEFAULT_SANDBOX,
    cspFrameSrc: [url.origin],
    cspScriptSrc: [],
  };
}

/**
 * Returns true if the given URL matches a known first-class provider
 * (i.e. not the generic iframe fallback). Used by smart-paste to decide
 * whether to convert a URL — we don't want to auto-convert random URLs
 * into iframes just because they're https.
 */
export function hasKnownProvider(rawUrl: string): boolean {
  const resolved = resolveEmbed(rawUrl);
  return resolved !== null && resolved.provider !== "iframe";
}

/** An embed's persisted TipTap node attrs, as stored in post JSON. */
export interface EmbedNodeAttrs {
  url?: unknown;
  src?: unknown;
  provider?: unknown;
  providerName?: unknown;
  orientation?: unknown;
  heightPx?: unknown;
  sandbox?: unknown;
  allow?: unknown;
  caption?: unknown;
}

function attrString(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function attrNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

const ORIENTATIONS: readonly EmbedOrientation[] = [
  "landscape",
  "portrait",
  "square",
  "auto",
];

/**
 * Resolve an `embed` node's persisted attrs into an embed descriptor.
 *
 * Trusts the persisted `src` so old posts keep rendering even after a
 * provider entry is removed, and falls back to the provider table when the
 * node only stores a URL (e.g. round-tripped from markdown). A URL that
 * resolves to a script widget always resolves to that widget: its markup
 * follows from the URL alone, and an X post embedded before X was a provider
 * was stored as a generic iframe X refuses to load.
 *
 * @param attrs - Persisted node attrs
 * @returns The embed, or null when the attrs name nothing embeddable
 * @example
 * ```ts
 * resolveEmbedFromAttrs({ url: "https://vimeo.com/123456789" })?.provider;
 * // "vimeo"
 * ```
 */
export function resolveEmbedFromAttrs(
  attrs: EmbedNodeAttrs | undefined,
): ResolvedEmbed | null {
  const url = attrString(attrs?.url);
  const fromUrl = url ? resolveEmbed(url) : null;
  if (fromUrl?.widget) return fromUrl;

  const persistedSrc = sanitizeUrl(attrString(attrs?.src));
  if (persistedSrc) {
    const orientation = attrString(attrs?.orientation) as EmbedOrientation;
    return {
      provider: attrString(attrs?.provider) || "iframe",
      providerName: attrString(attrs?.providerName) || "Embed",
      src: persistedSrc,
      url: url || persistedSrc,
      orientation: ORIENTATIONS.includes(orientation)
        ? orientation
        : "landscape",
      heightPx: attrNumber(attrs?.heightPx),
      sandbox: attrString(attrs?.sandbox) || DEFAULT_SANDBOX,
      allow: attrString(attrs?.allow) || undefined,
      cspFrameSrc: [],
      cspScriptSrc: [],
    };
  }

  return fromUrl;
}

/** The iframe that previews an embed inside the editor. */
export interface EmbedPreviewFrame {
  src: string;
  sandbox: string;
  allow?: string;
  orientation: EmbedOrientation;
  heightPx?: number;
  /**
   * `x-post`: the frame reports its own height through X's
   * `twttr.private.resize` message, and starts with none.
   */
  sizing?: "x-post";
}

/**
 * The iframe the editor shows for an embed. An iframe provider previews as
 * the iframe it publishes. An X post previews as the iframe `widgets.js`
 * would create, so the editor document runs no third-party script.
 *
 * @param embed - A resolved embed
 * @param theme - The editor's color scheme, passed to providers that theme
 * @returns The preview frame, or null when there is nothing to frame
 * @example
 * ```ts
 * getEmbedPreviewFrame(resolveEmbed("https://x.com/jack/status/20")!, "dark")?.src;
 * // "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true&theme=dark"
 * ```
 */
export function getEmbedPreviewFrame(
  embed: ResolvedEmbed,
  theme: "light" | "dark",
): EmbedPreviewFrame | null {
  if (embed.widget?.kind === "x-post") {
    const params = new URLSearchParams({
      id: embed.widget.postId,
      dnt: "true",
      theme,
    });
    return {
      src: `${X_POST_FRAME_URL}?${params.toString()}`,
      sandbox: `${DEFAULT_SANDBOX} allow-popups-to-escape-sandbox`,
      orientation: "auto",
      sizing: "x-post",
    };
  }

  const src = sanitizeUrl(embed.src);
  if (!src) return null;
  return {
    src,
    sandbox: embed.sandbox,
    allow: embed.allow,
    orientation: embed.orientation,
    heightPx: embed.heightPx,
  };
}
