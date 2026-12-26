/**
 * Unified App Configuration
 *
 * Resolves all configuration from environment + DB settings into a single
 * immutable object. Created once per request in middleware, then accessed
 * via `c.var.appConfig` everywhere else.
 *
 * Priority: DB > ENV > Default (for user-configurable fields)
 *           ENV > Default (for envOnly fields)
 */

import type { Bindings } from "../types/bindings.js";
import type { AppConfig } from "../types/config.js";
import { CONFIG_FIELDS } from "../types/config.js";
import { resolveCodeTheme } from "./code-theme.js";
import {
  WANDER_ACCESS_MODES,
  type ArchiveLayout,
  type FeedKind,
  type WanderAccessMode,
} from "../types/constants.js";
import { ASSET_BASE_SEGMENT, getPublicAssetBasePath } from "./asset-path.js";
import { resolveDiscoverMode } from "./discover.js";
import {
  getAuthSecret,
  getConfiguredSingleSiteUrl,
  getConfiguredStorageDriver,
  getDiscoverDefault,
  getEnvString,
  readEnvBoolean,
  readEnvInteger,
} from "./env.js";
import { readConfigEnvValue } from "./env-values.js";
import { parseLanguageList } from "../i18n/locales.js";
import { getPublicUrlForProvider, getMediaUrl, getImageUrl } from "./image.js";
import { normalizeTimeZone } from "./timezones.js";
import { getSiteOrigin, getSitePathPrefix, normalizeSiteUrl } from "./url.js";

/**
 * Whether an empty stored value means "never configured" for this field.
 *
 * The test is whether the editor could have produced the empty value, and it
 * mirrors what `normalizeConfigEditorDefinitionValue` accepts. A boolean takes
 * only `true` or `false`; a number has to parse; an enum has to name one of its
 * options. None of those can be stored empty, so an empty row for one of them
 * is not a choice anybody made — it comes from a path that skips validation,
 * and a snapshot's `db.sql`, replayed as raw SQL, is exactly that. Read as a
 * configured value it silences the environment variable the operator did set,
 * for as long as the row exists.
 *
 * Text is the opposite: clearing a description or a footer is an ordinary edit,
 * so an empty value there is a decision and keeps its precedence. So is an enum
 * that lists `""` among its options, the way `DASHBOARD_LANGUAGE` does, and one
 * whose options come from a runtime source, where nothing here can rule it
 * out.
 *
 * @param field - Config registry entry for the key being resolved
 * @returns True when an empty stored value should fall through to env/default
 *
 * @example
 * ```ts
 * isUnsetWhenEmpty(CONFIG_FIELDS.NOINDEX); // true  (boolean)
 * isUnsetWhenEmpty(CONFIG_FIELDS.SITE_FOOTER); // false (string)
 * ```
 */
function isUnsetWhenEmpty(
  field: (typeof CONFIG_FIELDS)[keyof typeof CONFIG_FIELDS],
): boolean {
  if (!("editor" in field)) return false;
  const editor = field.editor;
  switch (editor.type) {
    case "boolean":
    case "number":
      return true;
    case "enum":
      // Only a fixed option list proves the value is impossible. `""` is a real
      // choice for `DASHBOARD_LANGUAGE`, which offers it, and an enum drawing
      // its options from a runtime source cannot rule it out either.
      return (
        "options" in editor &&
        !(editor.options as readonly string[]).includes("")
      );
    default:
      return false;
  }
}

/**
 * Resolve a single config value following priority rules.
 *
 * Settings saved in the dashboard outrank the environment, which outranks the
 * default. The exception is an empty boolean or numeric value — see
 * {@link isUnsetWhenEmpty}, which explains why that is absence rather than
 * choice.
 *
 * @param key - CONFIG_FIELDS key
 * @param allSettings - DB settings map
 * @param env - Worker bindings
 * @returns Resolved string value
 */
function resolve(
  key: string,
  allSettings: Record<string, string>,
  env: Bindings,
): string {
  const field = CONFIG_FIELDS[key as keyof typeof CONFIG_FIELDS];
  if (!field) return "";

  // User-configurable: DB > ENV > Default
  if (!field.envOnly && Object.hasOwn(allSettings, key)) {
    const stored = allSettings[key] ?? "";
    if (stored !== "" || !isUnsetWhenEmpty(field)) {
      return stored;
    }
  }

  // ENV > Default
  const envValue = readConfigEnvValue(env, key as keyof typeof CONFIG_FIELDS);
  if (envValue) return envValue;

  if (field.defaultValue) return field.defaultValue;
  if ("fallbackKey" in field && field.fallbackKey) {
    return resolve(field.fallbackKey, allSettings, env);
  }

  return field.defaultValue;
}

/**
 * Resolve a fallback value (ENV > Default), skipping the database.
 * Used for placeholder values in forms.
 *
 * @param key - CONFIG_FIELDS key
 * @param env - Worker bindings
 * @returns Fallback value
 */
function resolveFallback(key: string, env: Bindings): string {
  const field = CONFIG_FIELDS[key as keyof typeof CONFIG_FIELDS];
  if (!field) return "";

  const envValue = readConfigEnvValue(env, key as keyof typeof CONFIG_FIELDS);
  if (envValue) return envValue;

  if (field.defaultValue) return field.defaultValue;
  if ("fallbackKey" in field && field.fallbackKey) {
    return resolveFallback(field.fallbackKey, env);
  }

  return field.defaultValue;
}

type RuntimeNumberConfigKey =
  | "PAGE_SIZE"
  | "SEARCH_PAGE_SIZE"
  | "ARCHIVE_PAGE_SIZE"
  | "SUMMARY_MAX_PARAGRAPHS"
  | "SUMMARY_MAX_CHARS"
  | "RSS_FEED_LIMIT"
  | "RSS_PUBLISH_DELAY_SECONDS";

/**
 * A numeric setting's value, or `fallback` when it isn't a whole number in
 * the setting's range. `fallback` defaults to the registry's default, so a
 * value the site can't use runs as the value `GET /api/settings` reports.
 */
function parseConfigInt(
  key: RuntimeNumberConfigKey,
  value: string,
  fallback = Number(CONFIG_FIELDS[key].defaultValue),
): number {
  const normalized = value.trim();
  const parsed = Number(normalized);
  const definition = CONFIG_FIELDS[key].editor;
  return normalized.length > 0 &&
    Number.isInteger(parsed) &&
    (definition.min === undefined || parsed >= definition.min) &&
    (definition.max === undefined || parsed <= definition.max)
    ? parsed
    : fallback;
}

/**
 * Resolve the runtime limits used for automatic post summaries.
 *
 * Internal maintenance routes run before the full config middleware, so they
 * use this focused resolver instead of assuming `c.var.appConfig` exists.
 *
 * @param env - Runtime bindings.
 * @param allSettings - DB settings map when available.
 * @returns Positive summary extraction limits with configured defaults.
 * @example
 * ```ts
 * resolveSummaryConfig({ SUMMARY_MAX_CHARS: "240" }).maxChars;
 * // 240
 * ```
 */
export function resolveSummaryConfig(
  env: Bindings,
  allSettings: Record<string, string> = {},
): {
  maxParagraphs: number;
  maxChars: number;
} {
  return {
    maxParagraphs: parseConfigInt(
      "SUMMARY_MAX_PARAGRAPHS",
      resolve("SUMMARY_MAX_PARAGRAPHS", allSettings, env),
    ),
    maxChars: parseConfigInt(
      "SUMMARY_MAX_CHARS",
      resolve("SUMMARY_MAX_CHARS", allSettings, env),
    ),
  };
}

function parseFeedKind(value: string, fallback: FeedKind): FeedKind {
  return value === "latest" || value === "featured" ? value : fallback;
}

function parseArchiveLayout(
  value: string,
  fallback: ArchiveLayout,
): ArchiveLayout {
  return value === "list" || value === "grid" ? value : fallback;
}

/**
 * Build a complete AppConfig from environment bindings and DB settings.
 *
 * Pure function — no side effects, no DB access.
 *
 * @param env - Cloudflare Worker bindings
 * @param allSettings - All DB settings (from `services.settings.getAll()`)
 * @returns Fully resolved AppConfig
 *
 * @example
 * ```ts
 * const allSettings = await services.settings.getAll();
 * const appConfig = resolveConfig(c.env, allSettings);
 * ```
 */
export function resolveConfig(
  env: Bindings,
  allSettings: Record<string, string>,
  options?: { siteUrl?: string },
): AppConfig {
  const summaryConfig = resolveSummaryConfig(env, allSettings);
  const pageSize = parseConfigInt(
    "PAGE_SIZE",
    resolve("PAGE_SIZE", allSettings, env),
  );
  const searchPageSize = parseConfigInt(
    "SEARCH_PAGE_SIZE",
    resolve("SEARCH_PAGE_SIZE", allSettings, env),
    pageSize,
  );
  const archivePageSize = parseConfigInt(
    "ARCHIVE_PAGE_SIZE",
    resolve("ARCHIVE_PAGE_SIZE", allSettings, env),
    pageSize,
  );
  const siteUrl = normalizeSiteUrl(
    options?.siteUrl ?? getConfiguredSingleSiteUrl(env),
  );
  const siteOrigin = getSiteOrigin(siteUrl);
  const sitePathPrefix = getSitePathPrefix(siteUrl);
  const storageDriver = getConfiguredStorageDriver(env);
  const r2PublicUrl = getEnvString(env, "R2_PUBLIC_URL") || "";
  const s3PublicUrl = getEnvString(env, "S3_PUBLIC_URL") || "";
  const localPublicUrl = getEnvString(env, "LOCAL_PUBLIC_URL") || "";
  const imageTransformUrl = getEnvString(env, "IMAGE_TRANSFORM_URL") || "";
  const demoMode = readEnvBoolean(env, "DEMO_MODE") ?? false;

  // Resolve avatar URL from storage key
  const siteAvatar = allSettings["SITE_AVATAR"] ?? "";
  let siteAvatarUrl = "";
  let siteAvatarThumbUrl = "";
  if (siteAvatar) {
    const publicUrl = getPublicUrlForProvider(
      storageDriver,
      r2PublicUrl,
      s3PublicUrl,
      localPublicUrl,
    );
    siteAvatarUrl = getMediaUrl(siteAvatar, publicUrl, sitePathPrefix);
    // The header and drawer marks render this at 32px and 24px, on every page,
    // in parallel with the render-blocking stylesheet. An untransformed avatar
    // is whatever the author uploaded — commonly a 512px PNG — so it competes
    // for the critical path with tens of times the bytes it can use. 128px
    // still covers a high-DPR header and a theme that enlarges the mark.
    siteAvatarThumbUrl = getImageUrl(siteAvatarUrl, imageTransformUrl, {
      width: 128,
      quality: 80,
      format: "auto",
      fit: "scale-down",
    });
  }

  // Description is "explicit" when set in DB or ENV (not just the default)
  const hasDbDescription = Object.hasOwn(allSettings, "SITE_DESCRIPTION");
  const dbDescription = allSettings["SITE_DESCRIPTION"];
  const envDescription = getEnvString(env, "SITE_DESCRIPTION");
  const siteDescriptionExplicit = hasDbDescription
    ? !!dbDescription
    : !!envDescription;

  // The owner's stored choice and the deployment's default stay apart, and
  // the registry default must not stand in for either: an absent row is what
  // lets `noindex` decide, and an absent binding is what makes Discover
  // opt-in for a self-hosted site.
  const discoverStoredValue = allSettings["DISCOVER"];
  const discoverDefaultValue = getDiscoverDefault(env);
  const noindex = demoMode || resolve("NOINDEX", allSettings, env) === "true";
  const rssFeedsEnabled =
    resolve("RSS_FEEDS_ENABLED", allSettings, env) === "true";

  return {
    // Site identity (DB > ENV > Default)
    siteName: resolve("SITE_NAME", allSettings, env),
    siteDescription: resolve("SITE_DESCRIPTION", allSettings, env),
    siteDescriptionExplicit,
    siteLanguage: resolve("SITE_LANGUAGE", allSettings, env),
    dashboardLanguage: resolve("DASHBOARD_LANGUAGE", allSettings, env),
    multilingualEnabled:
      resolve("MULTILINGUAL_ENABLED", allSettings, env) === "true",
    additionalLanguages: parseLanguageList(
      resolve("ADDITIONAL_LANGUAGES", allSettings, env),
    ),
    mainRssFeed: parseFeedKind(
      resolve("MAIN_RSS_FEED", allSettings, env),
      "featured",
    ),
    archiveDefaultLayout: parseArchiveLayout(
      resolve("ARCHIVE_DEFAULT_LAYOUT", allSettings, env),
      "list",
    ),
    timeZone: normalizeTimeZone(resolve("TIME_ZONE", allSettings, env)),
    siteFooter: resolve("SITE_FOOTER", allSettings, env),
    showJantBrandingOnHome:
      resolve("SHOW_JANT_BRANDING_ON_HOME", allSettings, env) === "true",
    noindex,
    discover: resolveDiscoverMode({
      storedValue: discoverStoredValue,
      defaultValue: discoverDefaultValue,
      demoMode,
      noindex,
      rssFeedsEnabled,
    }),
    publicApiEnabled:
      resolve("PUBLIC_API_ENABLED", allSettings, env) === "true",
    rssFeedsEnabled,

    // Infrastructure (ENV only)
    siteUrl,
    siteOrigin,
    sitePathPrefix,
    assetBasePath: (() => {
      const assetBaseUrl = (getEnvString(env, "ASSET_BASE_URL") ?? "")
        .trim()
        .replace(/\/+$/, "");
      return assetBaseUrl
        ? `${assetBaseUrl}/${ASSET_BASE_SEGMENT}`
        : getPublicAssetBasePath(sitePathPrefix);
    })(),
    authConfigured: !!getAuthSecret(env),

    // Media (ENV only)
    storageDriver,
    r2PublicUrl,
    s3PublicUrl,
    localPublicUrl,
    imageTransformUrl,

    // Upload (ENV only)
    uploadMaxFileSize: readEnvInteger(env, "UPLOAD_MAX_FILE_SIZE_MB") ?? 1024,

    // Summary extraction (DB > ENV > Default)
    summaryMaxParagraphs: summaryConfig.maxParagraphs,
    summaryMaxChars: summaryConfig.maxChars,

    // Slug (ENV only)
    slugIdLength: readEnvInteger(env, "SLUG_ID_LENGTH") ?? 5,

    // Pagination/feed (DB > ENV > Default)
    pageSize,
    searchPageSize,
    archivePageSize,
    rssFeedLimit: parseConfigInt(
      "RSS_FEED_LIMIT",
      resolve("RSS_FEED_LIMIT", allSettings, env),
    ),
    rssPublishDelaySeconds: parseConfigInt(
      "RSS_PUBLISH_DELAY_SECONDS",
      resolve("RSS_PUBLISH_DELAY_SECONDS", allSettings, env),
    ),

    // Demo (ENV only)
    demoEmail: getEnvString(env, "DEMO_EMAIL") || "",
    demoPassword: getEnvString(env, "DEMO_PASSWORD") || "",
    demoMode,

    // Theme (DB internal)
    themeId:
      allSettings["THEME"] ||
      getEnvString(env, "DEFAULT_THEME") ||
      CONFIG_FIELDS.DEFAULT_THEME.defaultValue,
    defaultThemeId:
      getEnvString(env, "DEFAULT_THEME") ||
      CONFIG_FIELDS.DEFAULT_THEME.defaultValue,
    fontThemeId:
      allSettings["FONT_THEME"] ||
      getEnvString(env, "DEFAULT_FONT_THEME") ||
      CONFIG_FIELDS.DEFAULT_FONT_THEME.defaultValue,
    defaultFontThemeId:
      getEnvString(env, "DEFAULT_FONT_THEME") ||
      CONFIG_FIELDS.DEFAULT_FONT_THEME.defaultValue,
    themeMode:
      allSettings["THEME_MODE"] === "light" ||
      allSettings["THEME_MODE"] === "dark"
        ? allSettings["THEME_MODE"]
        : "auto",
    codeTheme: resolveCodeTheme(allSettings["CODE_THEME"]),
    customCSS: allSettings["CUSTOM_CSS"] ?? "",
    customHeadHtml: allSettings["CUSTOM_HEAD_HTML"] ?? "",
    customBodyEndHtml: allSettings["CUSTOM_BODY_END_HTML"] ?? "",

    // Site appearance (DB internal)
    siteAvatar,
    showHeaderAvatar: allSettings["SHOW_HEADER_AVATAR"] === "true",
    navMoreLabel: (allSettings["NAV_MORE_LABEL"] ?? "").trim(),
    siteAvatarUrl,
    siteAvatarThumbUrl,
    faviconVersion: allSettings["SITE_FAVICON_VERSION"] ?? "",

    // View stats. The daily limit exists for one runtime: free-tier D1 allows
    // 100,000 rows written per UTC day and refuses every query, reads too,
    // once that is spent — so a well-read day must never be able to take the
    // site down with it. SQLite and Postgres on Node have no such quota, and
    // an unset variable there means no limit rather than the Cloudflare one.
    stats: {
      enabled: resolve("STATS_ENABLED", allSettings, env) === "true",
      dailyLimit:
        readEnvInteger(env, "STATS_DAILY_LIMIT") ??
        (env.NODE_DATABASE || env.NODE_SQLITE
          ? 0
          : Number(CONFIG_FIELDS.STATS_DAILY_LIMIT.defaultValue)),
    },

    // Wander (semantic roaming & related posts)
    wander: (() => {
      const hasWorkersAi = Boolean(env.AI && typeof env.AI.run === "function");
      const httpBaseUrl = (
        getEnvString(env, "EMBEDDING_BASE_URL") ?? ""
      ).trim();
      const httpModel =
        (getEnvString(env, "EMBEDDING_MODEL") ?? "").trim() ||
        "text-embedding-3-small";
      const providerConfigured = httpBaseUrl.length > 0 || hasWorkersAi;
      const providerLabel =
        httpBaseUrl.length > 0
          ? httpModel
          : hasWorkersAi
            ? `Cloudflare Workers AI (${(getEnvString(env, "EMBEDDING_MODEL") ?? "").trim() || "@cf/baai/bge-m3"})`
            : "";
      const rawStored = (allSettings["WANDER_ACCESS"] ?? "").trim();
      const storedAccess: WanderAccessMode | "" = (
        WANDER_ACCESS_MODES as readonly string[]
      ).includes(rawStored)
        ? (rawStored as WanderAccessMode)
        : "";
      const effectiveAccess: WanderAccessMode = !providerConfigured
        ? "off"
        : storedAccess || "everyone";
      const showRelated =
        (allSettings["WANDER_SHOW_RELATED"] ?? "true") !== "false";
      const parsedPublicCount = Number.parseInt(
        allSettings["WANDER_PUBLIC_READY_COUNT"] ?? "0",
        10,
      );
      const publicReadyCount =
        Number.isFinite(parsedPublicCount) && parsedPublicCount > 0
          ? parsedPublicCount
          : 0;
      const parsedReadyCount = Number.parseInt(
        allSettings["WANDER_READY_COUNT"] ?? "0",
        10,
      );
      const readyCount = Math.max(
        publicReadyCount,
        Number.isFinite(parsedReadyCount) && parsedReadyCount > 0
          ? parsedReadyCount
          : 0,
      );
      return {
        providerConfigured,
        providerLabel,
        access: effectiveAccess,
        storedAccess,
        showRelated,
        readyCount,
        publicReadyCount,
        lastIndexError: allSettings["WANDER_LAST_INDEX_ERROR"] ?? "",
      };
    })(),

    // Rate limiting (ENV only). Defaults are conservative enough for a
    // human typing in the search UI but reject bot floods.
    rateLimit: {
      enabled: readEnvBoolean(env, "RATE_LIMIT_ENABLED") ?? true,
      searchPerMinute: readEnvInteger(env, "RATE_LIMIT_SEARCH_PER_MIN") ?? 30,
    },

    // Settings form placeholders (ENV > Default, without DB)
    fallbacks: {
      siteName: resolveFallback("SITE_NAME", env),
      siteDescription: resolveFallback("SITE_DESCRIPTION", env),
      defaultTheme: resolveFallback("DEFAULT_THEME", env),
    },
  };
}
