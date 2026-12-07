/**
 * Tests for `POST /api/github-sync/webhook` signature verification.
 *
 * `setupWebhook()` registers every per-repo push webhook with a random
 * per-site secret (`GITHUB_SYNC_WEBHOOK_SECRET`). Enabling the optional
 * App-level `GITHUB_APP_WEBHOOK_SECRET` must not break those per-repo
 * deliveries while continuing to accept App-secret-signed payloads as a
 * fallback.
 */

import { describe, expect, it } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import { githubSyncWebhookRoutes } from "../github-sync.js";

const APP_ENV = {
  GITHUB_APP_ID: "12345",
  GITHUB_APP_SLUG: "jant-test",
  GITHUB_APP_PRIVATE_KEY: "test-key",
  GITHUB_APP_WEBHOOK_SECRET: "app-level-secret",
};

async function signPayload(payload: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  const hex = Array.from(new Uint8Array(mac))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
  return `sha256=${hex}`;
}

function makeWebhookRequest(
  body: string,
  signature: string,
  event = "ping",
): Request {
  return new Request("http://localhost/api/github-sync/webhook", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-GitHub-Event": event,
      "X-Hub-Signature-256": signature,
    },
    body,
  });
}

describe("POST /api/github-sync/webhook", () => {
  it("accepts a per-site webhook secret even when GITHUB_APP_WEBHOOK_SECRET is configured", async () => {
    const { app, services } = createTestApp({ env: APP_ENV });
    app.route("/api/github-sync", githubSyncWebhookRoutes);

    const siteSecret = "per-site-random-secret";
    await services.settings.set("GITHUB_SYNC_WEBHOOK_SECRET", siteSecret);

    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const sig = await signPayload(body, siteSecret);

    const res = await app.fetch(makeWebhookRequest(body, sig));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: "not a push event" });
  });

  it("still accepts GITHUB_APP_WEBHOOK_SECRET as a fallback", async () => {
    const { app, services } = createTestApp({ env: APP_ENV });
    app.route("/api/github-sync", githubSyncWebhookRoutes);

    await services.settings.set(
      "GITHUB_SYNC_WEBHOOK_SECRET",
      "per-site-random-secret",
    );

    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const sig = await signPayload(body, APP_ENV.GITHUB_APP_WEBHOOK_SECRET);

    const res = await app.fetch(makeWebhookRequest(body, sig));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, skipped: "not a push event" });
  });

  it("rejects an invalid signature with 401 when both secrets are configured", async () => {
    const { app, services } = createTestApp({ env: APP_ENV });
    app.route("/api/github-sync", githubSyncWebhookRoutes);

    await services.settings.set(
      "GITHUB_SYNC_WEBHOOK_SECRET",
      "per-site-random-secret",
    );

    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const sig = await signPayload(body, "wrong-secret");

    const res = await app.fetch(makeWebhookRequest(body, sig));
    expect(res.status).toBe(401);
  });

  it("returns 404 when neither secret is configured", async () => {
    const { app } = createTestApp();
    app.route("/api/github-sync", githubSyncWebhookRoutes);

    const body = JSON.stringify({ zen: "Keep it logically awesome." });
    const sig = await signPayload(body, "any-secret");

    const res = await app.fetch(makeWebhookRequest(body, sig));
    expect(res.status).toBe(404);
  });
});
