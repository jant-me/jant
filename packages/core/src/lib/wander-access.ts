/**
 * Wander Access & Deferred Indexing Helpers
 *
 * Centralizes visibility gating (access mode + cold-start threshold) and
 * background indexing triggers so navigation, pages, and write routes share
 * one rule.
 */

import type { Context } from "hono";
import type { AppConfig, Bindings } from "../types.js";
import type { AppVariables } from "../types/app-context.js";
import {
  WANDER_MIN_AUTHOR_THREADS,
  WANDER_MIN_PUBLIC_THREADS,
} from "../types/constants.js";
import { runDeferred } from "./deferred.js";
import { createEmbeddingProvider } from "./embedding.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

/**
 * Whether this viewer may open `/wander` and call Wander endpoints.
 *
 * @param appConfig - Resolved site config
 * @param isAuthenticated - Whether the site author is signed in
 * @returns True when Wander is configured and permitted for this viewer
 * @example
 * canViewWander(c.var.appConfig, c.var.isAuthenticated);
 */
export function canViewWander(
  appConfig: AppConfig,
  isAuthenticated: boolean,
): boolean {
  if (!appConfig?.wander?.providerConfigured) return false;
  if (appConfig.wander.access === "off") return false;
  if (appConfig.wander.access === "author") return isAuthenticated;
  return true;
}

/**
 * Whether the built-in `Wander` navigation item should be rendered for this
 * request.
 *
 * Signed-out readers only see it once the site has reached the minimum
 * indexed public thread threshold so new sites never expose an empty page.
 *
 * @param appConfig - Resolved site config
 * @param isAuthenticated - Whether the site author is signed in
 * @returns True when the Wander nav entry should render
 */
export function shouldShowWanderNavItem(
  appConfig: AppConfig,
  isAuthenticated: boolean,
): boolean {
  if (!canViewWander(appConfig, isAuthenticated)) return false;
  if (isAuthenticated) {
    return appConfig.wander.readyCount >= WANDER_MIN_AUTHOR_THREADS;
  }
  return appConfig.wander.publicReadyCount >= WANDER_MIN_PUBLIC_THREADS;
}

/**
 * Whether single post pages should query and render the Related posts section.
 *
 * @param appConfig - Resolved site config
 * @param isAuthenticated - Whether the site author is signed in
 * @returns True when Related posts should be loaded for this viewer
 */
export function shouldShowRelatedPosts(
  appConfig: AppConfig,
  isAuthenticated: boolean,
): boolean {
  if (!canViewWander(appConfig, isAuthenticated)) return false;
  if (!appConfig.wander.showRelated) return false;
  if (!isAuthenticated && appConfig.wander.publicReadyCount < 2) return false;
  return true;
}

/**
 * Schedule an asynchronous embedding + neighbor refresh for one thread after
 * a post mutation. No-op when Wander is off or no provider is configured.
 *
 * @param c - Hono request context
 * @param threadId - Thread root ID to re-index
 */
export function scheduleWanderThreadIndex(
  c: Context<Env>,
  threadId: string,
): void {
  const appConfig = c.var.appConfig;
  if (
    !appConfig.wander.providerConfigured ||
    appConfig.wander.access === "off"
  ) {
    return;
  }
  const provider = createEmbeddingProvider(c.env);
  if (!provider) return;

  const wander = c.var.services.wander;
  const multilingualEnabled = appConfig.multilingualEnabled;
  runDeferred(c, "Wander index thread", async () => {
    await wander.indexThread(provider, threadId, { multilingualEnabled });
  });
}

/**
 * Schedule cleanup of embedding & neighbor rows when a thread/post is deleted.
 *
 * @param c - Hono request context
 * @param threadId - Thread root ID to clean up or re-index
 */
export function scheduleWanderThreadCleanup(
  c: Context<Env>,
  threadId: string,
): void {
  const appConfig = c.var.appConfig;
  if (
    !appConfig.wander.providerConfigured ||
    appConfig.wander.access === "off"
  ) {
    return;
  }
  const provider = createEmbeddingProvider(c.env);
  const wander = c.var.services.wander;
  const multilingualEnabled = appConfig.multilingualEnabled;
  runDeferred(c, "Wander cleanup thread", async () => {
    if (provider) {
      await wander.indexThread(provider, threadId, { multilingualEnabled });
    } else {
      await wander.removeThread(threadId, { multilingualEnabled });
    }
  });
}
