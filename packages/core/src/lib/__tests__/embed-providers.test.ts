import { describe, expect, it } from "vitest";
import {
  getEmbedPreviewFrame,
  hasKnownProvider,
  resolveEmbed,
  resolveEmbedFromAttrs,
} from "../embed-providers.js";

describe("resolveEmbed", () => {
  it("returns null for empty input", () => {
    expect(resolveEmbed("")).toBeNull();
    expect(resolveEmbed("   ")).toBeNull();
  });

  it("returns null for invalid URLs", () => {
    expect(resolveEmbed("not a url")).toBeNull();
  });

  it("resolves YouTube watch URLs to nocookie embed", () => {
    const embed = resolveEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    expect(embed).not.toBeNull();
    expect(embed?.provider).toBe("youtube");
    expect(embed?.src).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    );
    expect(embed?.orientation).toBe("landscape");
    expect(embed?.cspFrameSrc).toContain("https://www.youtube-nocookie.com");
  });

  it("preserves the YouTube start timestamp from ?t=", () => {
    const embed = resolveEmbed(
      "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42",
    );
    expect(embed?.src).toContain("?start=42");
  });

  it("parses youtu.be timestamps in h/m/s form", () => {
    const embed = resolveEmbed("https://youtu.be/dQw4w9WgXcQ?t=1m30s");
    expect(embed?.src).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90",
    );
  });

  it("treats YouTube Shorts as portrait", () => {
    const embed = resolveEmbed("https://www.youtube.com/shorts/abc123def4");
    expect(embed?.provider).toBe("youtube");
    expect(embed?.orientation).toBe("portrait");
  });

  it("resolves Vimeo URLs", () => {
    const embed = resolveEmbed("https://vimeo.com/123456789");
    expect(embed?.provider).toBe("vimeo");
    expect(embed?.src).toBe("https://player.vimeo.com/video/123456789");
  });

  it("includes the unlisted-link hash for Vimeo", () => {
    const embed = resolveEmbed("https://vimeo.com/123456789/abcdef0123");
    expect(embed?.src).toBe(
      "https://player.vimeo.com/video/123456789?h=abcdef0123",
    );
  });

  it("resolves Spotify track URLs to embed iframe", () => {
    const embed = resolveEmbed(
      "https://open.spotify.com/track/4iV5W9uYEdYUVa79Axb7Rh",
    );
    expect(embed?.provider).toBe("spotify");
    expect(embed?.src).toBe(
      "https://open.spotify.com/embed/track/4iV5W9uYEdYUVa79Axb7Rh",
    );
    expect(embed?.heightPx).toBe(152);
  });

  it("resolves CodePen pen URLs", () => {
    const embed = resolveEmbed("https://codepen.io/owen/pen/PNaGbb");
    expect(embed?.provider).toBe("codepen");
    expect(embed?.src).toContain("codepen.io/owen/embed/PNaGbb");
  });

  it("falls back to a sandboxed generic iframe for unknown HTTPS URLs", () => {
    const embed = resolveEmbed("https://example.com/some-page");
    expect(embed?.provider).toBe("iframe");
    expect(embed?.providerName).toBe("example.com");
    expect(embed?.sandbox).toContain("allow-scripts");
    expect(embed?.cspFrameSrc).toEqual(["https://example.com"]);
  });

  it.each([
    ["https://x.com/jack/status/20", "https://twitter.com/jack/status/20"],
    [
      "https://twitter.com/jack/status/20?s=20&t=abc",
      "https://twitter.com/jack/status/20",
    ],
    [
      "https://mobile.twitter.com/jack/statuses/20",
      "https://twitter.com/jack/status/20",
    ],
    [
      "https://www.x.com/ian/status/20/photo/1",
      "https://twitter.com/ian/status/20",
    ],
    ["https://x.com/i/web/status/20", "https://twitter.com/i/status/20"],
    ["https://x.com/i/status/20", "https://twitter.com/i/status/20"],
  ])("resolves the X post %s to the widget", (input, src) => {
    const embed = resolveEmbed(input);
    expect(embed?.provider).toBe("x");
    expect(embed?.widget).toEqual({ kind: "x-post", postId: "20" });
    expect(embed?.src).toBe(src);
    expect(embed?.url).toBe(input);
    expect(embed?.cspScriptSrc).toEqual(["https://platform.twitter.com"]);
  });

  it("leaves X pages that are not posts to the iframe fallback", () => {
    expect(resolveEmbed("https://x.com/jack")?.provider).toBe("iframe");
    expect(resolveEmbed("https://x.com/home")?.widget).toBeUndefined();
  });

  it("rejects http://-only URLs from the iframe fallback", () => {
    expect(resolveEmbed("http://example.com")).toBeNull();
  });
});

describe("hasKnownProvider", () => {
  it("is true for first-class providers", () => {
    expect(
      hasKnownProvider("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
    ).toBe(true);
    expect(hasKnownProvider("https://vimeo.com/123456789")).toBe(true);
    expect(hasKnownProvider("https://x.com/jack/status/20")).toBe(true);
  });

  it("is false for the generic iframe fallback", () => {
    expect(hasKnownProvider("https://example.com")).toBe(false);
  });

  it("is false for invalid input", () => {
    expect(hasKnownProvider("nonsense")).toBe(false);
    expect(hasKnownProvider("")).toBe(false);
  });
});

describe("resolveEmbedFromAttrs", () => {
  it("trusts the persisted src of an iframe provider", () => {
    const embed = resolveEmbedFromAttrs({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      src: "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=5",
      provider: "youtube",
      orientation: "landscape",
    });
    expect(embed?.src).toBe(
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=5",
    );
  });

  it("resolves an X post stored as a generic iframe to the widget", () => {
    const embed = resolveEmbedFromAttrs({
      url: "https://x.com/jack/status/20",
      src: "https://x.com/jack/status/20",
      provider: "iframe",
    });
    expect(embed?.widget).toEqual({ kind: "x-post", postId: "20" });
  });

  it("rejects an unsafe persisted src", () => {
    expect(resolveEmbedFromAttrs({ src: "javascript:alert(1)" })).toBeNull();
  });
});

describe("getEmbedPreviewFrame", () => {
  it("previews an iframe provider with its published iframe", () => {
    const embed = resolveEmbed("https://open.spotify.com/track/abc123")!;
    expect(getEmbedPreviewFrame(embed, "light")).toEqual({
      src: "https://open.spotify.com/embed/track/abc123",
      sandbox: embed.sandbox,
      allow: embed.allow,
      orientation: "auto",
      heightPx: 152,
    });
  });

  it("previews an X post as the frame widgets.js would create", () => {
    const embed = resolveEmbed("https://twitter.com/jack/status/20")!;
    const frame = getEmbedPreviewFrame(embed, "dark");
    expect(frame?.src).toBe(
      "https://platform.twitter.com/embed/Tweet.html?id=20&dnt=true&theme=dark",
    );
    expect(frame?.sizing).toBe("x-post");
    expect(frame?.sandbox).toContain("allow-popups-to-escape-sandbox");
  });
});
