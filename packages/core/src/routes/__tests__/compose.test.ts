import { describe, it, expect, vi } from "vitest";
import { createTestApp } from "../../__tests__/helpers/app.js";
import { composeRoutes } from "../compose.js";
import { createEntityId } from "../../lib/ids.js";

function createMockStorage() {
  const files = new Map<string, { body: Uint8Array; contentType?: string }>();

  return {
    files,
    async put(
      key: string,
      body: Uint8Array | ReadableStream,
      opts?: { contentType?: string },
    ) {
      const bytes =
        body instanceof Uint8Array
          ? body
          : new Uint8Array(await new Response(body).arrayBuffer());
      files.set(key, { body: bytes, contentType: opts?.contentType });
    },
    async get(key: string) {
      const file = files.get(key);
      if (!file) return null;
      return {
        body: new Response(file.body).body as ReadableStream,
        contentType: file.contentType,
      };
    },
    async delete(key: string) {
      files.delete(key);
    },
  };
}

describe("Compose Routes", () => {
  describe("POST /compose", () => {
    it("redirects to signin when not authenticated", async () => {
      const { app } = createTestApp({ authenticated: false });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "note", bodyMarkdown: "Hello" }),
      });

      expect(res.status).toBe(302);
      expect(res.headers.get("Location")).toBe("/signin?redirect=%2Fcompose");
    });

    it("creates a note post and returns timeline card via SSE", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "note", bodyMarkdown: "Hello world" }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      const text = await res.text();
      // SSE closes the compose dialog and resets signals
      expect(text).toContain("datastar-patch-elements");
      expect(text).toContain("compose-dialog");

      // Verify post was created
      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);
      expect(posts[0].format).toBe("note");
      expect(posts[0].bodyText).toBe("Hello world");
      expect(posts[0].status).toBe("published");
    });

    it("creates a link post", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "link",
          title: "Example link",
          bodyMarkdown: "Check this out",
          url: "https://example.com",
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);
      expect(posts[0].format).toBe("link");
      expect(posts[0].url).toBe("https://example.com");
    });

    it("creates a quote post", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "quote",
          bodyMarkdown: "Great insight",
          quoteText: "The original quote",
          sourceUrl: "https://example.com/source",
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);
      expect(posts[0].format).toBe("quote");
      expect(posts[0].quoteText).toBe("The original quote");
    });

    it("saves a draft once under the ID the composer made", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);
      const id = createEntityId("post");
      const send = (extra: object) =>
        app.request("/compose", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({ id, format: "note", ...extra }),
        });

      // Nothing but photos, and none of them there yet.
      const pending = { status: "draft", attachmentsPending: true };
      expect((await send(pending)).status).toBe(200);
      expect((await services.posts.getById(id))?.status).toBe("draft");
      expect((await send(pending)).status).toBe(409);
      expect(await services.posts.list({ status: "draft" })).toHaveLength(1);

      // Only a draft may wait for its files.
      const published = await app.request("/compose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ format: "note", attachmentsPending: true }),
      });
      expect(published.status).toBe(400);
    });

    it("creates a draft and closes dialog with toast", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "note",
          bodyMarkdown: "Draft content",
          status: "draft",
        }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream");

      const text = await res.text();
      // Should close dialog and show toast, not prepend to timeline
      expect(text).toContain("compose-dialog");
      expect(text).toContain("Draft saved");
      expect(text).not.toContain("selector #timeline-items");

      const posts = await services.posts.list({ includeDrafts: true });
      expect(posts).toHaveLength(1);
      expect(posts[0].status).toBe("draft");
    });

    it("returns error for invalid format", async () => {
      const { app } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "invalid", bodyMarkdown: "Hello" }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/html");
      // Returns a toast error (text/html with error message)
      const text = await res.text();
      expect(text).toContain("toast-error");
    });

    it("attaches ordered attachment inputs when provided", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      // Create media first
      const media = await services.media.create({
        filename: "test.jpg",
        originalName: "test.jpg",
        mimeType: "image/jpeg",
        size: 1024,
        storageKey: "media/test.jpg",
        width: 800,
        height: 600,
      });

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "note",
          bodyMarkdown: "Post with media",
          attachments: [{ type: "media", mediaId: media.id }],
        }),
      });

      expect(res.status).toBe(200);

      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);

      // Verify media is attached
      const attachments = await services.media.getByPostId(posts[0].id);
      expect(attachments).toHaveLength(1);
      expect(attachments[0].id).toBe(media.id);
    });

    it("creates inline text attachments through the shared attachments schema", async () => {
      const storage = createMockStorage();
      const { app, services } = createTestApp({
        authenticated: true,
        storage,
      });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          format: "note",
          bodyMarkdown: "Post with attached text",
          attachments: [
            {
              type: "text",
              contentFormat: "markdown",
              content: "Attached body",
              summary: "Attached body",
            },
          ],
        }),
      });

      expect(res.status).toBe(200);

      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);

      const attachments = await services.media.getByPostId(posts[0].id);
      expect(attachments).toHaveLength(1);
      expect(attachments[0].mimeType).toBe("text/markdown; charset=utf-8");
      expect(attachments[0].mediaKind).toBe("text");

      const content = await services.media.getTextAttachmentContent(
        attachments[0].id,
        storage,
      );
      expect(content?.content).toBe("Attached body");
      // Markdown-only storage: a single .md object per text attachment.
      expect(storage.files.size).toBe(1);
    });

    it("resets compose signals after publishing", async () => {
      const { app } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ format: "note", bodyMarkdown: "Hello" }),
      });

      const text = await res.text();
      // SSE should include signal reset
      expect(text).toContain("datastar-patch-signals");
      expect(text).toContain('"_composeLoading":false');
    });

    it("returns error when format is missing", async () => {
      const { app } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ bodyMarkdown: "No format" }),
      });

      expect(res.status).toBe(200);
      const text = await res.text();
      expect(text).toContain("toast-error");
    });
  });

  describe("POST /compose (JSON mode)", () => {
    it("returns JSON for published note", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ format: "note", bodyMarkdown: "Hello JSON" }),
      });

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toContain("application/json");

      const data = await res.json();
      expect(data.status).toBe("published");
      expect(data.permalink).toBeDefined();

      const posts = await services.posts.list();
      expect(posts).toHaveLength(1);
      expect(posts[0].bodyText).toBe("Hello JSON");
    });

    it("returns JSON for draft", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          format: "note",
          bodyMarkdown: "Draft JSON",
          status: "draft",
        }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.status).toBe("draft");
      expect(data.toast).toBe("Draft saved.");

      const posts = await services.posts.list({ includeDrafts: true });
      expect(posts).toHaveLength(1);
      expect(posts[0].status).toBe("draft");
    });

    it("returns JSON error for invalid input", async () => {
      const { app } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const res = await app.request("/compose", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ format: "invalid", bodyMarkdown: "Hello" }),
      });

      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.status).toBe("error");
      expect(data.error).toBeDefined();
    });
  });

  describe("POST /compose/thread", () => {
    it("keeps the existing thread activity unchanged for a quiet multi-post reply", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);

      const root = await services.posts.create({
        format: "note",
        bodyMarkdown: "Existing root",
        publishedAt: 1000,
      });

      const res = await app.request("/compose/thread", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          posts: [
            {
              format: "note",
              bodyMarkdown: "Quiet reply one",
              status: "published",
              replyToId: root.id,
              quietReply: true,
              publishedAt: 9000,
            },
            {
              format: "note",
              bodyMarkdown: "Quiet reply two",
              status: "published",
            },
          ],
        }),
      });

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ status: "published" });

      const thread = await services.posts.getThread(root.id);
      expect(thread.map((post) => post.bodyText)).toEqual([
        "Existing root",
        "Quiet reply one",
        "Quiet reply two",
      ]);
      expect((await services.posts.getById(root.id))?.lastActivityAt).toBe(
        1000,
      );
    });

    // Saving a re-edited thread draft replaces the old draft with a new
    // thread. The composer sends the draft's own attachments back by ID, so
    // replacing it must not delete them.
    it("keeps the draft's attachments when a thread draft is saved again", async () => {
      const storage = createMockStorage();
      const { app, services } = createTestApp({
        authenticated: true,
        storage: storage as never,
      });
      app.route("/compose", composeRoutes);
      const upload = async (name: string) => {
        await storage.put(`media/${name}`, new Uint8Array([1, 2, 3]));
        return services.media.create({
          filename: name,
          originalName: name,
          mimeType: "image/jpeg",
          size: 3,
          storageKey: `media/${name}`,
          width: 800,
          height: 600,
        });
      };
      const kept = await upload("kept.jpg");
      const dropped = await upload("dropped.jpg");
      const draftPosts = await services.posts.createThreadWithAttachments(
        [
          {
            data: {
              format: "note",
              bodyMarkdown: "Draft root",
              status: "draft",
            },
            attachments: [
              { type: "media", mediaId: kept.id },
              { type: "media", mediaId: dropped.id },
            ],
          },
          {
            data: {
              format: "note",
              bodyMarkdown: "Draft reply",
              status: "draft",
            },
            attachments: [],
          },
        ],
        { media: services.media, storage, storageDriver: "r2" },
      );
      const draftRoot = draftPosts[0];
      if (!draftRoot) throw new Error("expected a draft root");

      const res = await app.request("/compose/thread", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          replaceThreadId: draftRoot.id,
          posts: [
            {
              format: "note",
              bodyMarkdown: "Draft root, edited",
              status: "draft",
              attachments: [{ type: "media", mediaId: kept.id }],
            },
            { format: "note", bodyMarkdown: "Draft reply", status: "draft" },
          ],
        }),
      });

      expect(res.status).toBe(200);
      expect(await services.posts.getById(draftRoot.id)).toBeNull();
      const [newRoot] = (await services.posts.list({ status: "draft" })).filter(
        (post) => post.replyToId === null,
      );
      expect(newRoot?.bodyText).toBe("Draft root, edited");
      expect((await services.media.getById(kept.id))?.postId).toBe(newRoot?.id);
      expect(storage.files.has("media/kept.jpg")).toBe(true);
      // The one the new version left out goes, as removing it on save does.
      expect(await services.media.getById(dropped.id)).toBeNull();
      expect(storage.files.has("media/dropped.jpg")).toBe(false);
    });

    // The composer saves a post's text before its files finish uploading, then
    // replaces that draft with the finished Thread. The ID is made in the
    // browser, so a request repeated after a lost response must land on the
    // same draft.
    it("saves a Thread's text first and publishes it under the same ID", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);
      const id = createEntityId("post");
      const send = (status: "draft" | "published", first: object = {}) =>
        app.request("/compose/thread", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            replaceThreadId: id,
            posts: [
              {
                id,
                format: "note",
                bodyMarkdown: "Root",
                status,
                attachmentsPending: status === "draft",
              },
              { format: "note", status, ...first },
            ],
          }),
        });

      // The second post is only a photo, still on its way.
      const pending = { attachmentsPending: true };
      expect((await send("draft", pending)).status).toBe(200);
      expect((await send("draft", pending)).status).toBe(200);
      expect(await services.posts.getThread(id)).toHaveLength(2);
      expect(await services.posts.list({ status: "draft" })).toHaveLength(2);

      expect((await send("published", { bodyMarkdown: "Second" })).status).toBe(
        200,
      );
      const thread = await services.posts.getThread(id);
      expect(thread.map((post) => [post.bodyText, post.status])).toEqual([
        ["Root", "published"],
        ["Second", "published"],
      ]);
      expect(await services.posts.list({ status: "draft" })).toHaveLength(0);

      // Sent once more by a tab that never heard back: the published Thread
      // must survive it.
      const late = await send("draft", pending);
      expect(late.status).toBe(409);
      expect((await services.posts.getById(id))?.status).toBe("published");
    });

    it("replaces every draft that continues a published Thread", async () => {
      const { app, services } = createTestApp({ authenticated: true });
      app.route("/compose", composeRoutes);
      const root = await services.posts.create({
        format: "note",
        bodyMarkdown: "Published root",
      });
      // A browser clock ahead of the server's: its ID sorts after any the
      // server makes, and the second post still has to come second.
      vi.useFakeTimers({ now: Date.now() + 3_600_000 });
      const id = createEntityId("post");
      vi.useRealTimers();
      const send = (status: "draft" | "published") =>
        app.request("/compose/thread", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            replaceThreadId: id,
            posts: [
              {
                id,
                format: "note",
                bodyMarkdown: "One",
                status,
                replyToId: root.id,
              },
              { format: "note", bodyMarkdown: "Two", status },
              { format: "note", bodyMarkdown: "Three", status },
            ],
          }),
        });

      expect((await send("draft")).status).toBe(200);
      expect((await send("published")).status).toBe(200);
      const thread = await services.posts.getThread(root.id);
      expect(thread.map((post) => [post.bodyText, post.status])).toEqual([
        ["Published root", "published"],
        ["One", "published"],
        ["Two", "published"],
        ["Three", "published"],
      ]);
    });
  });
});
