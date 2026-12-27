/**
 * What the Custom URLs settings page shows for a legacy archive path.
 *
 * The row is the whole affordance: it prints the query the path holds, and its
 * menu deletes. It deliberately offers no "turn into a smart collection" —
 * that row *is* the registration of its own address, so the collection it would
 * become could never be saved at the URL the offer was about.
 */

import { describe, expect, it } from "vitest";
import { createTestApp } from "../../../__tests__/helpers/app.js";
import { customUrlsRoutes } from "../custom-urls.js";

function createCustomUrlsTestApp() {
  const testApp = createTestApp({ authenticated: true });
  const { app } = testApp;

  app.use("*", async (c, next) => {
    c.set("publicPath", c.req.path);
    c.set("publicRequestUrl", c.req.url);
    await next();
  });

  app.route("/settings/custom-urls", customUrlsRoutes);

  return testApp;
}

describe("custom URLs settings page", () => {
  it("shows a legacy archive path and offers only deletion", async () => {
    const { app, services } = createCustomUrlsTestApp();

    // How a real legacy row exists: written before the create path was closed.
    await services.paths.create({
      path: "/notes-only",
      kind: "archive",
      archiveQuery: "format=note&title=none",
    });

    const res = await app.request("/settings/custom-urls");
    expect(res.status).toBe(200);

    const html = await res.text();
    expect(html).toContain("/notes-only");
    expect(html).toContain("/archive?format=note&amp;title=none");
    expect(html).toContain('data-custom-url-action="delete"');
    expect(html).not.toContain('data-custom-url-action="upgrade"');
  });

  // Datastar posts every signal of the form, so the fields of the types that
  // weren't chosen arrive empty.
  it("creates each type from what the form sends", async () => {
    const { app, services } = createCustomUrlsTestApp();
    const post = await services.posts.create({
      format: "note",
      title: "你好",
      bodyMarkdown: "正文",
      status: "published",
    });
    const collection = await services.collections.create({
      slug: "reading",
      title: "Reading",
    });
    const submit = (fields: Record<string, string>) =>
      app.request("/settings/custom-urls", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Datastar-Request": "true",
        },
        body: JSON.stringify({
          path: "",
          targetType: "redirect",
          targetId: "",
          toPath: "",
          redirectType: "301",
          archiveQuery: "",
          ...fields,
        }),
      });

    for (const fields of [
      { path: "posts/你好", targetType: "post", targetId: post.slug },
      { path: "阅读", targetType: "collection", targetId: "reading" },
      { path: "旧文章", targetType: "redirect", toPath: "/posts/你好" },
    ]) {
      expect((await submit(fields)).status, fields.path).toBe(200);
    }
    expect(await (await submit({ path: "nowhere" })).text()).toContain(
      "Redirect target path is required",
    );

    expect(
      (await services.customUrls.list()).map(({ path, targetId, toPath }) => ({
        path,
        targetId,
        toPath,
      })),
    ).toEqual(
      expect.arrayContaining([
        { path: "posts/你好", targetId: post.id, toPath: null },
        { path: "阅读", targetId: collection.id, toPath: null },
        { path: "旧文章", targetId: null, toPath: "/posts/你好" },
      ]),
    );
    const html = await (await app.request("/settings/custom-urls")).text();
    expect(html).toContain("/posts/你好");
  });
});
