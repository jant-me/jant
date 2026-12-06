/**
 * Wander Settings Content
 *
 * Configure access (`off` | `author` | `everyone`), whether Related posts
 * appear at the bottom of post pages, and inspect/run the semantic index.
 */

import { msg } from "@lingui/core/macro";
import { useLingui } from "../../../i18n/context.js";
import type { WanderAccessMode } from "../../../types.js";
import type { WanderIndexStatus } from "../../../services/wander.js";
import { WANDER_MIN_PUBLIC_THREADS } from "../../../types/constants.js";
import { NAVIGATION_SETTINGS_PATH } from "../../../lib/settings-paths.js";
import { toPublicPath } from "../../../lib/url.js";

export interface WanderSettingsViewProps {
  providerConfigured: boolean;
  providerLabel: string;
  isHosted: boolean;
  access: WanderAccessMode;
  showRelated: boolean;
  status: WanderIndexStatus;
  sitePathPrefix?: string;
  demoMode?: boolean;
  autoStartIndex?: boolean;
}

export function WanderContent({
  providerConfigured,
  providerLabel,
  isHosted,
  access,
  showRelated,
  status,
  sitePathPrefix = "",
  demoMode = false,
  autoStartIndex = false,
}: WanderSettingsViewProps) {
  const { i18n } = useLingui();
  const settingsAction = toPublicPath("/settings/wander", sitePathPrefix);
  const indexBatchUrl = toPublicPath("/api/wander/index-batch", sitePathPrefix);
  const navHref = toPublicPath(NAVIGATION_SETTINGS_PATH, sitePathPrefix);
  const wanderHref = toPublicPath("/wander", sitePathPrefix);

  const pct =
    status.totalThreads > 0
      ? Math.min(
          100,
          Math.round((status.indexedThreads / status.totalThreads) * 100),
        )
      : 0;
  const indexingTemplate = i18n._(
    msg({
      message: "Indexing {indexed} of {total} posts…",
      comment:
        "@context: Live progress label on Wander settings while batch indexing runs",
    }),
    { indexed: "{indexed}", total: "{total}" },
  );
  const indexedTemplate = i18n._(
    msg({
      message: "{indexed} of {total} posts indexed.",
      comment: "@context: Summary count of indexed posts on Wander settings",
    }),
    { indexed: "{indexed}", total: "{total}" },
  );

  return (
    <div
      class="flex flex-col gap-8 max-w-form settings-wander-root"
      data-wander-settings
      data-wander-index-url={indexBatchUrl}
      data-wander-autostart={autoStartIndex ? "1" : undefined}
      data-tpl-indexing={indexingTemplate}
      data-tpl-indexed={indexedTemplate}
    >
      <div>
        <div class="flex items-baseline justify-between gap-4 mb-1">
          <h2 class="text-lg font-medium">
            {i18n._(
              msg({
                message: "Wander",
                comment: "@context: Settings page heading for Wander",
              }),
            )}
          </h2>
          {access !== "off" && (
            <a
              href={wanderHref}
              class="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            >
              {i18n._(
                msg({
                  message: "Visit /wander ↗",
                  comment:
                    "@context: Plain link from Wander settings to open the public /wander page",
                }),
              )}
            </a>
          )}
        </div>
        <p class="text-sm text-muted-foreground">
          {i18n._(
            msg({
              message:
                "Browse connected posts on /wander and show related posts below single posts.",
              comment: "@context: Settings intro text for Wander",
            }),
          )}
        </p>
      </div>

      {!providerConfigured ? (
        <div class="alert">
          <section>
            <h3 class="font-medium mb-1">
              {i18n._(
                msg({
                  message: "Embedding provider not configured",
                  comment:
                    "@context: Alert heading when Wander has no configured embedding provider",
                }),
              )}
            </h3>
            <p class="text-sm text-muted-foreground">
              {i18n._(
                msg({
                  message:
                    "Add a Cloudflare Workers AI binding ([ai] in wrangler.toml) or set EMBEDDING_BASE_URL and EMBEDDING_MODEL to turn on Wander and related posts.",
                  comment:
                    "@context: Instructions for enabling Wander on a self-hosted deployment",
                }),
              )}
            </p>
          </section>
        </div>
      ) : (
        <>
          <form
            method="post"
            action={settingsAction}
            class="flex flex-col gap-6"
          >
            <fieldset class="flex flex-col gap-3" disabled={demoMode}>
              <legend class="text-sm font-medium mb-1">
                {i18n._(
                  msg({
                    message: "Access",
                    comment:
                      "@context: Radio group legend for Wander access mode",
                  }),
                )}
              </legend>

              <label class="settings-wander-radio-option">
                <input
                  type="radio"
                  name="access"
                  value="off"
                  checked={access === "off"}
                />
                <span>
                  <span class="block text-sm font-medium">
                    {i18n._(
                      msg({
                        message: "Off",
                        comment: "@context: Wander access option — disabled",
                      }),
                    )}
                  </span>
                  <span class="block text-xs text-muted-foreground">
                    {i18n._(
                      msg({
                        message:
                          "Turns off /wander and related posts, and stops indexing new posts.",
                        comment: "@context: Description for Wander Off mode",
                      }),
                    )}
                  </span>
                </span>
              </label>

              <label class="settings-wander-radio-option">
                <input
                  type="radio"
                  name="access"
                  value="author"
                  checked={access === "author"}
                />
                <span>
                  <span class="block text-sm font-medium">
                    {i18n._(
                      msg({
                        message: "Only me",
                        comment:
                          "@context: Wander access option — signed-in author only",
                      }),
                    )}
                  </span>
                  <span class="block text-xs text-muted-foreground">
                    {i18n._(
                      msg({
                        message:
                          "Available only when signed in, including private posts.",
                        comment:
                          "@context: Description for Wander Only me mode",
                      }),
                    )}
                  </span>
                </span>
              </label>

              <label class="settings-wander-radio-option">
                <input
                  type="radio"
                  name="access"
                  value="everyone"
                  checked={access === "everyone"}
                />
                <span>
                  <span class="block text-sm font-medium">
                    {i18n._(
                      msg({
                        message: "Everyone",
                        comment:
                          "@context: Wander access option — public visitors and author",
                      }),
                    )}
                  </span>
                  <span class="block text-xs text-muted-foreground">
                    {i18n._(
                      msg({
                        message:
                          "Public visitors see public posts once at least {count} are indexed. Signed-in views include private posts.",
                        comment:
                          "@context: Description for Wander Everyone mode",
                      }),
                      { count: WANDER_MIN_PUBLIC_THREADS },
                    )}
                  </span>
                </span>
              </label>
            </fieldset>

            <label class="settings-wander-checkbox-option">
              <input
                type="checkbox"
                name="showRelated"
                value="true"
                checked={showRelated}
                disabled={demoMode}
              />
              <span>
                <span class="block text-sm font-medium">
                  {i18n._(
                    msg({
                      message: "Show related posts",
                      comment:
                        "@context: Checkbox toggling Related posts on single post pages",
                    }),
                  )}
                </span>
                <span class="block text-xs text-muted-foreground">
                  {i18n._(
                    msg({
                      message:
                        "Lists up to three related posts at the bottom of a post page.",
                      comment:
                        "@context: Helper text for Related posts checkbox",
                    }),
                  )}
                </span>
              </span>
            </label>

            <div class="flex items-center gap-3">
              <button type="submit" class="btn" disabled={demoMode}>
                {i18n._(
                  msg({
                    message: "Save changes",
                    comment: "@context: Submit button on Wander settings",
                  }),
                )}
              </button>
            </div>

            {access !== "off" && (
              <p class="text-xs text-muted-foreground">
                {i18n._(
                  msg({
                    message:
                      "Choose whether Wander appears in your header or More menu in ",
                    comment:
                      "@context: Prefix before Navigation settings link on Wander settings",
                  }),
                )}
                <a href={navHref} class="underline underline-offset-2">
                  {i18n._(
                    msg({
                      message: "Navigation",
                      comment: "@context: Link label to Navigation settings",
                    }),
                  )}
                </a>
                .
              </p>
            )}
          </form>

          <hr class="border-border" />

          <section class="flex flex-col gap-3" data-wander-index-panel>
            <div class="flex items-baseline justify-between gap-4">
              <h3 class="text-sm font-medium">
                {i18n._(
                  msg({
                    message: "Post index",
                    comment:
                      "@context: Section heading for Wander index status",
                  }),
                )}
              </h3>
              {!isHosted && providerLabel && (
                <span class="text-xs text-muted-foreground">
                  {providerLabel}
                </span>
              )}
            </div>

            <p class="text-xs text-muted-foreground">
              {i18n._(
                msg({
                  message:
                    "Jant indexes the text of each post to find related ones. New and edited posts are indexed automatically.",
                  comment:
                    "@context: Plain explanation of how Wander post indexing works",
                }),
              )}
            </p>

            <p class="text-sm text-muted-foreground" data-wander-index-summary>
              {indexedTemplate
                .replace("{indexed}", String(status.indexedThreads))
                .replace("{total}", String(status.totalThreads))}
            </p>

            <div
              class="settings-wander-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={pct}
              data-wander-progress
            >
              <div
                class="settings-wander-progress-fill"
                style={`width: ${pct}%`}
                data-wander-progress-fill
              />
            </div>

            {status.lastError && (
              <p class="text-xs text-destructive" data-wander-index-error>
                {status.lastError}
              </p>
            )}

            <div class="flex items-center gap-3 pt-1">
              {status.pendingThreads > 0 && (
                <button
                  type="button"
                  class="btn"
                  data-wander-index-start
                  disabled={demoMode}
                >
                  {i18n._(
                    msg({
                      message: "Index remaining ({count})",
                      comment:
                        "@context: Button to index unindexed historical threads",
                    }),
                    { count: status.pendingThreads },
                  )}
                </button>
              )}
              <button
                type="button"
                class="btn-outline"
                data-wander-index-rebuild
                disabled={demoMode || status.totalThreads === 0}
              >
                {i18n._(
                  msg({
                    message: "Rebuild index",
                    comment:
                      "@context: Secondary button to rebuild all thread embeddings and neighbors",
                  }),
                )}
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
