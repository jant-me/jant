/**
 * Wander Temporal Formatting Helpers
 *
 * Shared between `/wander` pages and Wander share cards so directional time
 * gaps, compact `YYYY.MM` coordinates, and total trail spans stay identical.
 */

import { msg } from "@lingui/core/macro";
import type { Context } from "hono";
import { getI18n } from "../i18n/index.js";
import type { Bindings } from "../types.js";
import type { AppVariables } from "../types/app-context.js";

type Env = { Bindings: Bindings; Variables: AppVariables };

const DAY_SECONDS = 24 * 60 * 60;

/**
 * Format the directional time gap between two connected posts
 * ("3 months earlier", "2 years later", "Same day").
 *
 * @param c - Hono context with i18n
 * @param gapSeconds - Signed difference (`next - prev`) in seconds
 * @returns Localized directional gap label
 *
 * @example
 * ```ts
 * formatWanderGap(c, 90 * 86400); // "3 months later"
 * ```
 */
export function formatWanderGap(c: Context<Env>, gapSeconds: number): string {
  const i18n = getI18n(c);
  const isEarlier = gapSeconds < 0;
  const diffDays = Math.floor(Math.abs(gapSeconds) / DAY_SECONDS);
  if (diffDays >= 365) {
    const years = Math.max(1, Math.round(diffDays / 365));
    if (isEarlier) {
      return years === 1
        ? i18n._(
            msg({
              message: "1 year earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 year older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} years earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple years older than the previous one",
            }),
            { count: years },
          );
    }
    return years === 1
      ? i18n._(
          msg({
            message: "1 year later",
            comment:
              "@context: Time gap on /wander when the next post is 1 year newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} years later",
            comment:
              "@context: Time gap on /wander when the next post is multiple years newer than the previous one",
          }),
          { count: years },
        );
  }
  if (diffDays >= 30) {
    const months = Math.min(11, Math.max(1, Math.round(diffDays / 30)));
    if (isEarlier) {
      return months === 1
        ? i18n._(
            msg({
              message: "1 month earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 month older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} months earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple months older than the previous one",
            }),
            { count: months },
          );
    }
    return months === 1
      ? i18n._(
          msg({
            message: "1 month later",
            comment:
              "@context: Time gap on /wander when the next post is 1 month newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} months later",
            comment:
              "@context: Time gap on /wander when the next post is multiple months newer than the previous one",
          }),
          { count: months },
        );
  }
  if (diffDays >= 1) {
    if (isEarlier) {
      return diffDays === 1
        ? i18n._(
            msg({
              message: "1 day earlier",
              comment:
                "@context: Time gap on /wander when the next post is 1 day older than the previous one",
            }),
          )
        : i18n._(
            msg({
              message: "{count} days earlier",
              comment:
                "@context: Time gap on /wander when the next post is multiple days older than the previous one",
            }),
            { count: diffDays },
          );
    }
    return diffDays === 1
      ? i18n._(
          msg({
            message: "1 day later",
            comment:
              "@context: Time gap on /wander when the next post is 1 day newer than the previous one",
          }),
        )
      : i18n._(
          msg({
            message: "{count} days later",
            comment:
              "@context: Time gap on /wander when the next post is multiple days newer than the previous one",
          }),
          { count: diffDays },
        );
  }
  return i18n._(
    msg({
      message: "Same day",
      comment:
        "@context: Time gap label when two connected posts are from the same day",
    }),
  );
}

/**
 * Format the total time span covered by a Wander trail (earliest to latest
 * stop), e.g. "3 years", "8 months", "12 days", or null when all stops fall
 * within the same day.
 *
 * @param c - Hono context with i18n
 * @param spanSeconds - Non-negative span between earliest and latest timestamps
 * @returns Localized span label, or null when under a day
 *
 * @example
 * ```ts
 * formatWanderSpan(c, 3 * 365 * 86400); // "3 years"
 * ```
 */
export function formatWanderSpan(
  c: Context<Env>,
  spanSeconds: number,
): string | null {
  const i18n = getI18n(c);
  const diffDays = Math.floor(Math.abs(spanSeconds) / DAY_SECONDS);
  if (diffDays >= 365) {
    const years = Math.max(1, Math.round(diffDays / 365));
    return years === 1
      ? i18n._(
          msg({
            message: "1 year",
            comment:
              "@context: Total time span label on a Wander share card when stops span 1 year",
          }),
        )
      : i18n._(
          msg({
            message: "{count} years",
            comment:
              "@context: Total time span label on a Wander share card when stops span multiple years",
          }),
          { count: years },
        );
  }
  if (diffDays >= 30) {
    const months = Math.min(11, Math.max(1, Math.round(diffDays / 30)));
    return months === 1
      ? i18n._(
          msg({
            message: "1 month",
            comment:
              "@context: Total time span label on a Wander share card when stops span 1 month",
          }),
        )
      : i18n._(
          msg({
            message: "{count} months",
            comment:
              "@context: Total time span label on a Wander share card when stops span multiple months",
          }),
          { count: months },
        );
  }
  if (diffDays >= 1) {
    return diffDays === 1
      ? i18n._(
          msg({
            message: "1 day",
            comment:
              "@context: Total time span label on a Wander share card when stops span 1 day",
          }),
        )
      : i18n._(
          msg({
            message: "{count} days",
            comment:
              "@context: Total time span label on a Wander share card when stops span multiple days",
          }),
          { count: diffDays },
        );
  }
  return null;
}

/**
 * Format a compact year.month marker for the Wander trail breadcrumb and share
 * card header (e.g. "2025.03").
 *
 * @param timestampSec - Unix timestamp in seconds
 * @param timeZone - IANA time zone name
 * @returns Compact `YYYY.MM` coordinate
 *
 * @example
 * ```ts
 * formatWanderTrailDate(1741000000, "UTC"); // "2025.03"
 * ```
 */
export function formatWanderTrailDate(
  timestampSec: number,
  timeZone: string,
): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
    }).formatToParts(new Date(timestampSec * 1000));
    const y = parts.find((p) => p.type === "year")?.value ?? "";
    const m = parts.find((p) => p.type === "month")?.value ?? "";
    if (y && m) return `${y}.${m}`;
  } catch {
    // Fallback to UTC below.
  }
  const date = new Date(timestampSec * 1000);
  return `${date.getUTCFullYear()}.${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}
