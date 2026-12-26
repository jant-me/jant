import type { Context } from "hono";
import type { Bindings } from "../types.js";
import type { AppVariables } from "../types/app-context.js";
import { I18nProvider } from "../i18n/context.js";
import { getNavigationData } from "./navigation.js";
import { SiteHeader } from "../ui/layouts/SiteLayout.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

const INCLUDE_SITE_HEADER_RESPONSE = "include";
const SITE_HEADER_RESPONSE_HEADER = "x-jant-site-header";

/**
 * Render the current public site header as a replaceable HTML fragment.
 *
 * @param c - Current Hono request context
 * @returns Server-rendered header, drawer backdrop, and mobile drawer HTML
 *
 * @example
 * ```typescript
 * const headerHtml = await renderSiteHeaderHtml(c);
 * return c.json({ headerHtml });
 * ```
 */
export async function renderSiteHeaderHtml(c: Context<Env>): Promise<string> {
  const navData = await getNavigationData(c, { includeCollections: false });

  return String(
    <I18nProvider c={c}>
      <SiteHeader
        siteName={navData.siteName}
        links={navData.links}
        currentPath={navData.currentPath}
        sitePathPrefix={navData.sitePathPrefix}
        basePath={navData.basePath}
        siteAvatarThumbUrl={navData.siteAvatarThumbUrl}
        showHeaderAvatar={navData.showHeaderAvatar}
        navMoreLabel={navData.navMoreLabel}
      />
    </I18nProvider>,
  );
}

/**
 * Add the current site header to a response when the client asked for it with
 * `X-Jant-Site-Header: include`, so the settings page can swap its own header
 * without a reload.
 *
 * @param c - Current Hono request context
 * @param body - The response body
 * @returns The body, with `headerHtml` when it was asked for
 * @example
 * return c.json(await withSiteHeaderHtml(c, item));
 */
export async function withSiteHeaderHtml<T extends object>(
  c: Context<Env>,
  body: T,
): Promise<T | (T & { headerHtml: string })> {
  if (
    c.req.header(SITE_HEADER_RESPONSE_HEADER) !== INCLUDE_SITE_HEADER_RESPONSE
  ) {
    return body;
  }

  return {
    ...body,
    headerHtml: await renderSiteHeaderHtml(c),
  };
}
