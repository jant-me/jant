import type { Context } from "hono";
import { renderToString } from "hono/jsx/dom/server";
import { describe, expect, it } from "vitest";
import { I18nProvider } from "../../../../i18n/context.js";
import { createI18n } from "../../../../i18n/i18n.js";
import type { GitHubSyncStatus } from "../GitHubSyncContent.js";

async function loadGitHubSyncContent() {
  const { GitHubSyncContent } = await import("../GitHubSyncContent.js");
  return GitHubSyncContent;
}

function renderGitHubSyncContent(
  props: Parameters<Awaited<ReturnType<typeof loadGitHubSyncContent>>>[0],
  locale: Parameters<typeof createI18n>[0] = "en",
) {
  const i18n = createI18n(locale);
  const c = {
    get(key: string) {
      if (key === "i18n") return i18n;
      return undefined;
    },
  } as unknown as Context;

  I18nProvider({ c, children: "" });

  return loadGitHubSyncContent().then((GitHubSyncContent) =>
    renderToString(GitHubSyncContent(props)),
  );
}

function connectedStatus(overrides: Partial<GitHubSyncStatus> = {}): {
  status: GitHubSyncStatus;
} {
  return {
    status: {
      enabled: true,
      repo: "owner/repo",
      lastPushSha: null,
      webhookId: null,
      lastPushAt: null,
      authMode: "app",
      appConfigured: true,
      pending: false,
      lastError: null,
      ...overrides,
    },
  };
}

describe("GitHubSyncContent disconnect affordance", () => {
  it("keeps the disconnect section heading visually distinct from the disconnect button", async () => {
    const html = await renderGitHubSyncContent(connectedStatus());

    // Regression: the heading and the button both used to render as bare red
    // text (`text-destructive` heading + `btn-ghost text-destructive` button),
    // so the page read as two identical "Disconnect" links. The heading must
    // stay neutral and the button must keep a real button affordance.
    const sectionMatch = html.match(/<h3[^>]*>(\s*)Disconnect/);
    expect(sectionMatch, "disconnect section heading exists").toBeTruthy();
    expect(sectionMatch![0]).not.toContain("text-destructive");

    const buttonMatch = html.match(
      /<button[^>]*data-indicator="_disconnecting"[^>]*>/,
    );
    expect(buttonMatch, "disconnect button exists").toBeTruthy();
    expect(buttonMatch![0]).toContain("text-destructive");
    expect(buttonMatch![0]).not.toContain("btn-ghost");
    expect(buttonMatch![0]).toMatch(/btn-outline|btn-destructive/);
  });

  it("renders exactly one disconnect action button", async () => {
    const html = await renderGitHubSyncContent(connectedStatus());
    const matches = html.match(/data-indicator="_disconnecting"/g);
    expect(matches).toHaveLength(1);
  });
});
