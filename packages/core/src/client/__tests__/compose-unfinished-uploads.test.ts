// @vitest-environment happy-dom

/**
 * Sending a post while its files are still uploading, and leaving before they
 * are up. The composer, the bridge, and the backups are the real ones; only
 * the server and the byte transfer are stand-ins.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ComposeLabels } from "../components/compose-types.js";
import type { JantComposeDialog } from "../components/jant-compose-dialog.js";
import type { JantComposeEditor } from "../components/jant-compose-editor.js";
import type { Editor } from "@tiptap/core";
import { uploadAndInsertInlineImage } from "../tiptap/inline-image-upload.js";
import { hasActiveSubmissions } from "../compose-submissions.js";
import { QUEUED_TOAST_STORAGE_KEY } from "../toast.js";

interface UploadResult {
  id: string;
  filename: string;
  originalName: string;
  url: string;
  mimeType: string;
  size: number;
}

interface Transfer {
  onProgress?: (fraction: number) => void;
  finish: (id: string) => void;
  fail: () => void;
}

const transfers = new Map<string, Transfer>();

vi.mock("../image-processor.js", () => ({
  ImageProcessor: {
    processToFile: async (file: File) => ({
      file,
      width: 10,
      height: 10,
      blurhash: "LEHV6nWB2yk8pyo0adR*.7kCMdnj",
    }),
  },
}));

vi.mock("../upload-session.js", () => ({
  uploadViaSession: (
    file: File,
    _metadata: unknown,
    onProgress?: (fraction: number) => void,
  ) =>
    new Promise<UploadResult>((resolve, reject) => {
      transfers.set(file.name, {
        onProgress,
        finish: (id) =>
          resolve({
            id,
            filename: file.name,
            originalName: file.name,
            url: `/media/${id}.jpg`,
            mimeType: "image/jpeg",
            size: 8,
          }),
        fail: () => reject(new Error("Connection lost")),
      });
    }),
}));

await import("../compose-bridge.js");
await import("../components/jant-compose-editor.js");
await import("../components/jant-compose-dialog.js");

// ── The server ──────────────────────────────────────────────────────

interface StoredPost {
  id: string;
  status: string;
  slug: string;
  format: string;
  body: string | null;
  replyToId: string | null;
  threadId: string;
  publishedAt: number | null;
  attachments: string[];
}

interface SentRequest {
  method: string;
  path: string;
  body: Record<string, unknown>;
}

const server = {
  posts: new Map<string, StoredPost>(),
  requests: [] as SentRequest[],
  offline: false,
  /** Handles the request, but the answer never gets back. */
  loseNextAnswer: false,
};

const attachmentIds = (value: unknown) =>
  ((value ?? []) as { mediaId?: string }[]).flatMap((item) =>
    item.mediaId ? [item.mediaId] : [],
  );

function asResponse(post: StoredPost) {
  return {
    ...post,
    title: null,
    url: null,
    quoteText: null,
    sourceName: null,
    rating: 0,
    visibility: "public",
    collectionIds: [],
    language: "en",
    attachments: post.attachments.map((id) => ({
      id,
      type: "media",
      url: `/media/${id}.jpg`,
      previewUrl: `/media/${id}.jpg`,
      mimeType: "image/jpeg",
      originalName: `${id}.jpg`,
    })),
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function createPost(
  body: Record<string, unknown>,
  id: string,
  parent?: StoredPost,
) {
  const post: StoredPost = {
    id,
    status: String(body.status),
    slug: `slug-${server.posts.size + 1}`,
    format: String(body.format),
    body: (body.body as string) ?? null,
    replyToId: parent?.id ?? (body.replyToId as string) ?? null,
    threadId: parent?.threadId ?? id,
    publishedAt: body.status === "published" ? 1_700_000_000 : null,
    attachments: attachmentIds(body.attachments),
  };
  server.posts.set(id, post);
  return post;
}

let minted = 0;
const mintId = () => `pst_minted${(minted += 1)}`;

function handle(
  method: string,
  url: URL,
  body: Record<string, unknown>,
): Response {
  const path = url.pathname;
  if (path === "/compose" && method === "POST") {
    if (server.posts.has(String(body.id))) {
      return json({ error: "This post is already saved." }, 409);
    }
    const post = createPost(body, (body.id as string) ?? mintId());
    return json({
      status: post.status,
      permalink: `/${post.slug}`,
      toast: "Draft saved.",
    });
  }
  if (path === "/compose/thread" && method === "POST") {
    const replaced = body.replaceThreadId as string | undefined;
    for (const post of [...server.posts.values()]) {
      if (post.threadId === replaced) server.posts.delete(post.id);
    }
    let parent: StoredPost | undefined;
    for (const item of body.posts as Record<string, unknown>[]) {
      parent = createPost(item, (item.id as string) ?? mintId(), parent);
    }
    return json({ status: parent?.status, toast: "Draft saved." });
  }
  const post = server.posts.get(path.replace("/api/posts/", ""));
  if (path === "/api/posts") {
    const drafts = [...server.posts.values()].filter(
      (item) => item.status === "draft",
    );
    return json({ posts: drafts.map(asResponse) });
  }
  if (path.startsWith("/api/posts/")) {
    if (!post) return json({ error: "Not found" }, 404);
    if (method === "PUT") {
      if (typeof body.status === "string") post.status = body.status;
      if (typeof body.body === "string") post.body = body.body;
      if (body.attachments !== undefined) {
        post.attachments = attachmentIds(body.attachments);
      }
    }
    return json(asResponse(post));
  }
  return json({}, 404);
}

/** Requests that write a post, in the order they were sent. */
const writes = () =>
  server.requests.filter((request) => request.method !== "GET");

// ── The author ──────────────────────────────────────────────────────

const labels = {
  uploading: "Uploading...",
  publishing: "Publishing...",
  saving: "Saving...",
  published: "Published!",
  postUpdated: "Post updated.",
  draftSaved: "Draft saved.",
  draftRestored: "Draft restored.",
  draftFilesMissing: "Some files are missing.",
  confirmFailedFilesTitle: "Some files didn't upload",
  confirmFailedFilesSubtitle: "Retry or remove them, or publish without them.",
  confirmFailedFilesEmpty: "The post would be empty without them.",
  confirmFailedFilesPublish: "Publish without them",
  confirmFailedFilesDraftSubtitle:
    "Retry or remove them, or save without them.",
  confirmFailedFilesDraftEmpty: "The draft would be empty without them.",
  confirmFailedFilesSave: "Save without them",
  confirmCloseTitle: "Save to drafts?",
  confirmCloseSave: "Save",
  confirmCloseDiscard: "Don't save",
  confirmCloseCancel: "Keep editing",
  uploadFailedDraft: "Some uploads failed. Saved as draft.",
  uploadFailedTextSaved: "Some files didn't upload. Your text is saved.",
  publishFailedOffline: "Couldn't reach the server.",
} as unknown as ComposeLabels;

async function settle(times = 12) {
  for (let i = 0; i < times; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function openPage(
  options: { pageMode?: boolean } = {},
): Promise<JantComposeDialog> {
  document.body.innerHTML = '<div id="toast-container"></div>';
  const el = document.createElement("jant-compose-dialog") as JantComposeDialog;
  el.labels = labels;
  if (options.pageMode) {
    el.pageMode = true;
    document.body.appendChild(el);
  } else {
    const dialog = document.createElement("dialog");
    dialog.appendChild(el);
    document.body.appendChild(dialog);
  }
  await settle();
  return el;
}

/** Past the wait that tells a failure from the page closing. */
async function settleFailure() {
  await new Promise((resolve) => setTimeout(resolve, 1050));
  await settle();
}

const editorsOf = (el: JantComposeDialog) => [
  ...el.querySelectorAll<JantComposeEditor>("jant-compose-editor"),
];

function doc(text: string) {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  };
}

function write(el: JantComposeDialog, text: string, index = 0) {
  editorsOf(el)[index].populate({
    format: "note",
    bodyJson: JSON.stringify(doc(text)),
  });
}

const textOf = (editor: JantComposeEditor) =>
  JSON.stringify(editor.getData().body);

async function attach(el: JantComposeDialog, names: string[], index = 0) {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]);
  editorsOf(el)[index].addFiles(
    names.map((name) => new File([bytes], name, { type: "image/jpeg" })),
  );
  // Reading a file takes as long as it takes, and a test may fail or finish
  // its transfer right after this.
  await vi.waitUntil(() => names.every((name) => transfers.has(name)));
  await settle();
}

type Internals = {
  _submit: (status: "published" | "draft") => void;
  _saveDraftToStorage: () => void;
  _confirmPanelOpen: boolean;
  _threadItems: { id: string; format: string }[];
};
const inside = (el: JantComposeDialog) => el as unknown as Internals;

async function send(
  el: JantComposeDialog,
  status: "published" | "draft" = "published",
) {
  inside(el)._submit(status);
  await settle();
}

/**
 * The page goes away as it stands: this browser keeps its storage, the server
 * keeps what reached it, and nothing still running gets any further.
 */
async function leavePage() {
  const stored = { ...globalThis.localStorage } as Record<string, string>;
  const posts = globalThis.structuredClone([...server.posts]);
  document.body.innerHTML = "";
  for (const transfer of transfers.values()) transfer.fail();
  await settleFailure();
  // A real page takes its saves with it. Here they share the module with the
  // next page, which would leave a post alone while one still runs.
  await vi.waitUntil(() => !hasActiveSubmissions());
  await settle();
  document.body.innerHTML = "";
  globalThis.localStorage.clear();
  for (const [key, value] of Object.entries(stored)) {
    globalThis.localStorage.setItem(key, value);
  }
  server.posts = new Map(posts);
  server.requests = [];
  transfers.clear();
}

const backups = () =>
  Object.keys(globalThis.localStorage).filter(
    (key) =>
      key === "jant:compose-draft" || key.startsWith("jant:compose-edit:"),
  );

const progressToast = () => document.getElementById("toast-compose-deferred");
const toastTexts = () =>
  [...document.querySelectorAll("#toast-container .toast span")].map((item) =>
    item.textContent?.trim(),
  );
const EDITED = "pst_edited";

function publishedPost(attachments: string[] = ["med_old"]) {
  server.posts.set(EDITED, {
    id: EDITED,
    status: "published",
    slug: "hello",
    format: "note",
    body: JSON.stringify(doc("Old text")),
    replyToId: null,
    threadId: EDITED,
    publishedAt: 1_700_000_000,
    attachments,
  });
}

async function editWith(text: string, files: string[]) {
  const el = await openPage();
  await el.openEdit(EDITED);
  await settle();
  const editor = editorsOf(el)[0];
  editor.populate({ format: "note", bodyJson: JSON.stringify(doc(text)) });
  await attach(el, files);
  return el;
}

describe("sending a post whose files are still uploading", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    globalThis.localStorage.clear();
    globalThis.sessionStorage.clear();
    server.posts = new Map();
    server.requests = [];
    server.offline = false;
    server.loseNextAnswer = false;
    transfers.clear();
    minted = 0;
    vi.spyOn(globalThis.location, "reload").mockImplementation(() => {});
    vi.spyOn(globalThis.location, "assign").mockImplementation(() => {});
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = new URL(
        input instanceof Request ? input.url : String(input),
        "http://localhost",
      );
      const method = init?.method ?? "GET";
      if (server.offline) throw new TypeError("Failed to fetch");
      const body = init?.body
        ? (JSON.parse(String(init.body)) as Record<string, unknown>)
        : {};
      const known =
        url.pathname.startsWith("/compose") ||
        url.pathname.startsWith("/api/posts");
      if (known) server.requests.push({ method, path: url.pathname, body });
      const res = handle(method, url, body);
      if (server.loseNextAnswer && method !== "GET") {
        server.loseNextAnswer = false;
        throw new TypeError("Failed to fetch");
      }
      return res;
    });
  });

  afterEach(async () => {
    for (const transfer of transfers.values()) transfer.finish("med_late");
    await settle(20);
    expect(hasActiveSubmissions()).toBe(false);
  });

  describe("editing a published post", () => {
    beforeEach(() => publishedPost());

    it("saves the text before the files, and leaves the post's own files alone", async () => {
      const el = await editWith("New text", ["a.jpg", "b.jpg"]);
      await send(el);

      const post = server.posts.get(EDITED);
      expect(post?.body).toContain("New text");
      expect(post?.status).toBe("published");
      expect(post?.attachments).toEqual(["med_old"]);
      expect(writes()).toHaveLength(1);

      transfers.get("a.jpg")?.finish("med_a");
      transfers.get("b.jpg")?.finish("med_b");
      await settle();

      expect(server.posts.get(EDITED)?.attachments).toEqual([
        "med_old",
        "med_a",
        "med_b",
      ]);
      expect(writes()).toHaveLength(2);
      expect(backups()).toEqual([]);
    });

    it("keeps every finished file in the backup, and finishes the edit after a reload", async () => {
      const el = await editWith("New text", ["a.jpg", "b.jpg"]);
      await send(el);
      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      await leavePage();

      // Twice: restoring it once must not use the backup up.
      for (let visit = 0; visit < 2; visit++) {
        const again = await openPage();
        await again.openEdit(EDITED);
        await settle();
        const editor = editorsOf(again)[0];
        expect(textOf(editor)).toContain("New text");
        expect(editor._attachments.map((item) => item.mediaId)).toEqual([
          "med_old",
          "med_a",
        ]);
        // Said once: the backup written after that no longer counts on it.
        if (visit === 0) {
          expect(toastTexts()).toContain("Some files are missing.");
        }
        inside(again)._saveDraftToStorage();
        expect(backups()).toEqual([`jant:compose-edit:${EDITED}`]);
        document.body.innerHTML = "";
      }

      const last = await openPage();
      await last.openEdit(EDITED);
      await settle();
      last.requestClose();
      expect(inside(last)._confirmPanelOpen).toBe(true);
      last.requestClose();

      await send(last);
      expect(server.posts.get(EDITED)?.attachments).toEqual([
        "med_old",
        "med_a",
      ]);
      expect(backups()).toEqual([]);
    });

    it("keeps a restored backup until the save it goes out with has landed", async () => {
      const el = await openPage();
      await el.openEdit(EDITED);
      await settle();
      write(el, "Only here");
      await settle();
      inside(el)._saveDraftToStorage();
      await leavePage();

      const again = await openPage();
      await again.openEdit(EDITED);
      await settle();
      server.offline = true;
      await send(again);
      expect(backups()).toEqual([`jant:compose-edit:${EDITED}`]);

      await leavePage();
      server.offline = false;
      const last = await openPage();
      await last.openEdit(EDITED);
      await settle();
      expect(textOf(editorsOf(last)[0])).toContain("Only here");
    });

    it("puts the files back in the composer when some fail, with the text already saved", async () => {
      const el = await editWith("New text", ["a.jpg", "b.jpg"]);
      await send(el);
      transfers.get("a.jpg")?.finish("med_a");
      transfers.get("b.jpg")?.fail();
      await settleFailure();

      expect(server.posts.get(EDITED)?.body).toContain("New text");
      expect(toastTexts()).toContain(
        "Some files didn't upload. Your text is saved.",
      );
      const editor = editorsOf(el)[0];
      expect(
        editor._attachments.map((item) => [item.mediaId, item.status]),
      ).toEqual([
        ["med_old", "done"],
        ["med_a", "done"],
        [null, "error"],
      ]);

      // Retry sends only the one that failed.
      transfers.clear();
      (editor as unknown as { _retryAllFailed: () => void })._retryAllFailed();
      await settle();
      expect([...transfers.keys()]).toEqual(["b.jpg"]);
      transfers.get("b.jpg")?.finish("med_b");
      await settle();
      await send(el);
      expect(server.posts.get(EDITED)?.attachments).toEqual([
        "med_old",
        "med_a",
        "med_b",
      ]);
      expect(backups()).toEqual([]);
    });

    it("hands the uploads over when the post is opened again before they are done", async () => {
      const el = await editWith("New text", ["a.jpg"]);
      await send(el);
      await el.openEdit(EDITED);
      await settle();

      expect(progressToast()?.className).toContain("toast-out");
      const editor = editorsOf(el)[0];
      expect(editor._attachments.map((item) => item.status)).toEqual([
        "done",
        "uploading",
      ]);

      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      // The first save let go; only the author sends it now.
      expect(server.posts.get(EDITED)?.attachments).toEqual(["med_old"]);
      expect(editor._attachments[1]?.mediaId).toBe("med_a");
      await send(el);
      expect(server.posts.get(EDITED)?.attachments).toEqual([
        "med_old",
        "med_a",
      ]);
    });

    it("leaves an inline image out of the text until it is up", async () => {
      const el = await editWith("New text", []);
      const { _editor: tiptap } = editorsOf(el)[0] as unknown as {
        _editor: Editor;
      };
      let finish: (value: { url: string }) => void = () => {};
      const inline = uploadAndInsertInlineImage(
        tiptap,
        new File(["png"], "inline.png", { type: "image/png" }),
        () => new Promise((resolve) => (finish = resolve)),
      );
      await send(el);
      expect(server.posts.get(EDITED)?.body).toContain("New text");
      expect(server.posts.get(EDITED)?.body).not.toContain("blob:");

      // One that finishes before the rest still has to reach the post.
      finish({ url: "/media/med_inline.png" });
      await inline;
      await settle();
      expect(server.posts.get(EDITED)?.body).toContain("/media/med_inline.png");
      expect(server.posts.get(EDITED)?.attachments).toEqual(["med_old"]);
      expect(backups()).toEqual([]);
    });

    it("sends one request when there is nothing left to upload", async () => {
      const el = await editWith("New text", ["a.jpg"]);
      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      await send(el);
      expect(writes()).toHaveLength(1);
      expect(writes()[0]?.body).toMatchObject({ status: "published" });
      expect(server.posts.get(EDITED)?.attachments).toEqual([
        "med_old",
        "med_a",
      ]);
    });
  });

  describe("a new post", () => {
    it("waits as a draft and is published once, under one ID", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg"]);
      await send(el);

      expect([...server.posts.values()]).toMatchObject([
        { status: "draft", attachments: [] },
      ]);
      const [id] = server.posts.keys();
      expect(backups()).toEqual([`jant:compose-edit:${id}`]);

      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      expect([...server.posts.values()]).toMatchObject([
        { id, status: "published", attachments: ["med_a"] },
      ]);
      expect(backups()).toEqual([]);
    });

    it("comes back after a reload and goes out as the same post", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg", "b.jpg"]);
      await send(el);
      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      const [id] = server.posts.keys();
      await leavePage();

      for (let visit = 0; visit < 2; visit++) {
        const again = await openPage();
        await again.openNew();
        await settle();
        expect(textOf(editorsOf(again)[0])).toContain("Fresh");
        inside(again)._saveDraftToStorage();
        expect(backups()).toHaveLength(1);
        document.body.innerHTML = "";
      }

      const last = await openPage();
      await last.openNew();
      await settle();
      last.requestClose();
      expect(inside(last)._confirmPanelOpen).toBe(true);
      last.requestClose();
      await send(last);
      expect([...server.posts.values()]).toMatchObject([
        { id, status: "published", attachments: ["med_a"] },
      ]);
      expect(backups()).toEqual([]);
    });

    it("makes no second draft when the answer to the first save was lost", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg"]);
      server.loseNextAnswer = true;
      await send(el);
      await settleFailure();
      transfers.get("a.jpg")?.finish("med_a");
      await settle();

      expect([...server.posts.values()]).toMatchObject([
        { status: "published", attachments: ["med_a"] },
      ]);
    });

    it("says it was published when only the answer to that was lost", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg"]);
      await send(el);
      server.loseNextAnswer = true;
      transfers.get("a.jpg")?.finish("med_a");
      await settleFailure();

      expect([...server.posts.values()]).toMatchObject([
        { status: "published", attachments: ["med_a"] },
      ]);
      expect(globalThis.location.reload).toHaveBeenCalled();
      expect(backups()).toEqual([]);
    });

    it("stays a draft when a file fails", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg", "b.jpg"]);
      await send(el);
      transfers.get("a.jpg")?.finish("med_a");
      transfers.get("b.jpg")?.fail();
      await settle();

      // A closing page sees its uploads fail like this too. It must not get as
      // far as giving up on the file and the backup that knows about it.
      expect(writes()).toHaveLength(1);
      expect(backups()).toHaveLength(1);

      await settleFailure();
      expect([...server.posts.values()]).toMatchObject([
        { status: "draft", attachments: ["med_a"] },
      ]);
      expect(toastTexts()).toContain("Some uploads failed. Saved as draft.");
    });

    it("goes back to the composer, files still uploading, when offline", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await attach(el, ["a.jpg"]);
      server.offline = true;
      await send(el);
      await settleFailure();

      expect(toastTexts()).toContain("Couldn't reach the server.");
      const editor = editorsOf(el)[0];
      expect(textOf(editor)).toContain("Fresh");
      expect(editor._attachments.map((item) => item.status)).toEqual([
        "uploading",
      ]);

      server.offline = false;
      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      await send(el);
      expect([...server.posts.values()]).toMatchObject([
        { status: "published", attachments: ["med_a"] },
      ]);
      expect(backups()).toEqual([]);
    });

    it("saves a post that is only photos as a draft first", async () => {
      const el = await openPage();
      await el.openNew();
      await attach(el, ["a.jpg"]);
      await send(el);
      expect(writes()[0]?.body).toMatchObject({
        status: "draft",
        attachmentsPending: true,
      });
    });

    it("behaves the same on the compose page", async () => {
      const el = await openPage({ pageMode: true });
      write(el, "Fresh");
      await attach(el, ["a.jpg"]);
      await send(el);
      expect([...server.posts.values()]).toMatchObject([{ status: "draft" }]);

      transfers.get("a.jpg")?.finish("med_a");
      await settle();
      expect([...server.posts.values()]).toMatchObject([
        { status: "published", attachments: ["med_a"] },
      ]);
      expect(backups()).toEqual([]);
      expect(editorsOf(el)[0]._attachments).toEqual([]);
    });

    it("sends one request, with no ID, when there is nothing left to upload", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Fresh");
      await send(el);
      expect(writes()).toHaveLength(1);
      expect(writes()[0]?.body.id).toBeUndefined();
      expect(writes()[0]?.body.status).toBe("published");
    });
  });

  it("keeps an unfinished reply with the post it answers", async () => {
    publishedPost();
    const el = await openPage();
    await el.openReply(EDITED);
    await settle();
    write(el, "An answer");
    await attach(el, ["a.jpg"]);
    await send(el);
    const draft = [...server.posts.values()][1];
    expect(draft).toMatchObject({ status: "draft", replyToId: EDITED });
    await leavePage();

    const other = await openPage();
    await other.openReply("pst_other");
    await settle();
    expect(textOf(editorsOf(other)[0])).not.toContain("An answer");
    document.body.innerHTML = "";

    const again = await openPage();
    await again.openReply(EDITED);
    await settle();
    expect(textOf(editorsOf(again)[0])).toContain("An answer");
    await send(again);
    expect([...server.posts.values()][1]).toMatchObject({
      id: draft?.id,
      status: "published",
      replyToId: EDITED,
    });
    expect(server.posts.size).toBe(2);
  });

  it("saves a Thread as one draft first, then publishes it under the same ID", async () => {
    const el = await openPage();
    await el.openNew();
    inside(el)._threadItems = [
      { id: "t1", format: "note" },
      { id: "t2", format: "note" },
    ];
    await settle();
    write(el, "First", 0);
    write(el, "Second", 1);
    await attach(el, ["a.jpg"], 1);
    await send(el);

    const drafts = [...server.posts.values()];
    expect(drafts.map((post) => post.status)).toEqual(["draft", "draft"]);

    transfers.get("a.jpg")?.finish("med_a");
    await settle();
    const posts = [...server.posts.values()];
    expect(posts.map((post) => [post.status, post.attachments])).toEqual([
      ["published", []],
      ["published", ["med_a"]],
    ]);
    expect(posts[0]?.id).toBe(drafts[0]?.id);
    expect(backups()).toEqual([]);
  });

  describe("the progress toast", () => {
    it("shows a percentage, then that the post is being saved, and no check mark until it is", async () => {
      publishedPost();
      const el = await editWith("New text", ["a.jpg", "b.jpg"]);
      await send(el);

      transfers.get("a.jpg")?.onProgress?.(1);
      transfers.get("b.jpg")?.onProgress?.(0.5);
      await settle();
      expect(progressToast()?.textContent?.trim()).toBe("Uploading... 75%");
      expect(progressToast()?.className).toContain("toast-progress");

      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      const respond = vi.mocked(globalThis.fetch).getMockImplementation();
      vi.mocked(globalThis.fetch).mockImplementation(async (input, init) => {
        if (init?.method === "PUT") await held;
        return respond?.(input, init) as Promise<Response>;
      });
      transfers.get("a.jpg")?.finish("med_a");
      transfers.get("b.jpg")?.finish("med_b");
      await settle();
      expect(progressToast()?.textContent?.trim()).toBe("Saving...");
      expect(progressToast()?.className).toContain("toast-progress");

      answer();
      await settle();
      expect(
        globalThis.sessionStorage.getItem(QUEUED_TOAST_STORAGE_KEY),
      ).toContain("Post updated.");
    });
  });

  it("asks before the page closes until the post is saved", async () => {
    publishedPost();
    const el = await editWith("New text", ["a.jpg"]);
    await send(el);
    const leaving = () => {
      const event = new Event("beforeunload", { cancelable: true });
      globalThis.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(leaving()).toBe(true);

    transfers.get("a.jpg")?.finish("med_a");
    await settle();
    expect(leaving()).toBe(false);
  });

  describe("a file that failed before the post is sent", () => {
    const sheet = (el: JantComposeDialog) => ({
      title: el.querySelector(".compose-confirm-title")?.textContent?.trim(),
      subtitle: el
        .querySelector(".compose-confirm-subtitle")
        ?.textContent?.trim(),
      buttons: [...el.querySelectorAll(".compose-confirm-action")].map((item) =>
        item.textContent?.trim(),
      ),
    });
    const press = async (el: JantComposeDialog, label: string) => {
      [...el.querySelectorAll<HTMLButtonElement>(".compose-confirm-action")]
        .find((item) => item.textContent?.trim() === label)
        ?.click();
      await settle();
    };
    const key = async (target: HTMLElement, init: Record<string, unknown>) => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
      await settle();
    };
    async function attachFailed(el: JantComposeDialog, index = 0) {
      await attach(el, ["lost.jpg"], index);
      transfers.get("lost.jpg")?.fail();
      await settle();
    }
    async function insertInline(el: JantComposeDialog) {
      const { _editor: tiptap } = editorsOf(el)[0] as unknown as {
        _editor: Editor;
      };
      let fail: () => void = () => {};
      const inline = uploadAndInsertInlineImage(
        tiptap,
        new File(["png"], "inline.png", { type: "image/png" }),
        () =>
          new Promise((_resolve, reject) => {
            fail = () => reject(new Error("Connection lost"));
          }),
      );
      await settle();
      return async () => {
        fail();
        await inline;
        await settle();
      };
    }

    const composers: [
      string,
      () => Promise<{ el: JantComposeDialog; index?: number }>,
    ][] = [
      [
        "a new post",
        async () => {
          const el = await openPage();
          await el.openNew();
          return { el };
        },
      ],
      [
        "a new post on the compose page",
        async () => ({ el: await openPage({ pageMode: true }) }),
      ],
      [
        "a reply",
        async () => {
          publishedPost();
          const el = await openPage();
          await el.openReply(EDITED);
          return { el };
        },
      ],
      [
        "a published post",
        async () => {
          publishedPost([]);
          const el = await openPage();
          await el.openEdit(EDITED);
          return { el };
        },
      ],
      [
        "a later post of a Thread",
        async () => {
          const el = await openPage();
          await el.openNew();
          inside(el)._threadItems = [
            { id: "t1", format: "note" },
            { id: "t2", format: "note" },
          ];
          await settle();
          write(el, "First", 0);
          return { el, index: 1 };
        },
      ],
    ];

    it.each(composers)("is asked about first in %s", async (_name, open) => {
      const { el, index = 0 } = await open();
      await settle();
      write(el, "Words", index);
      await attach(el, ["kept.jpg"], index);
      transfers.get("kept.jpg")?.finish("med_kept");
      await attachFailed(el, index);

      await send(el);
      expect(writes()).toEqual([]);
      expect(sheet(el)).toEqual({
        title: "Some files didn't upload",
        subtitle: "Retry or remove them, or publish without them.",
        buttons: ["Publish without them", "Keep editing"],
      });

      // Back to a composer that still has everything.
      await press(el, "Keep editing");
      expect(inside(el)._confirmPanelOpen).toBe(false);
      expect(writes()).toEqual([]);
      const editor = editorsOf(el)[index];
      expect(textOf(editor)).toContain("Words");
      expect(editor._attachments.map((item) => item.status)).toEqual([
        "done",
        "error",
      ]);

      await send(el);
      await press(el, "Publish without them");
      expect(writes()).toHaveLength(1);
      const post = [...server.posts.values()].at(-1);
      expect(post).toMatchObject({
        status: "published",
        attachments: ["med_kept"],
      });
      expect(post?.body).toContain("Words");
    });

    /** Opens a composer with words, a file that is up, and one that failed. */
    async function openWithFailed(
      open: (typeof composers)[number][1],
    ): Promise<{ el: JantComposeDialog; editor: JantComposeEditor }> {
      const { el, index = 0 } = await open();
      await settle();
      write(el, "Words", index);
      await attach(el, ["kept.jpg"], index);
      transfers.get("kept.jpg")?.finish("med_kept");
      await attachFailed(el, index);
      return { el, editor: editorsOf(el)[index] };
    }
    const [newPost, newPostPage] = composers.map(([, open]) => open);
    const savedDraft: (typeof composers)[number] = [
      "a saved draft",
      async () => {
        publishedPost([]);
        const draft = server.posts.get(EDITED);
        if (draft) draft.status = "draft";
        const el = await openPage();
        await el.openDraft(EDITED);
        return { el };
      },
    ];

    it.each([
      ...composers.filter(([name]) => name !== "a published post"),
      savedDraft,
    ])("is asked about before %s is saved as a draft", async (_name, open) => {
      const { el, editor } = await openWithFailed(open);

      await send(el, "draft");
      expect(writes()).toEqual([]);
      expect(sheet(el)).toEqual({
        title: "Some files didn't upload",
        subtitle: "Retry or remove them, or save without them.",
        buttons: ["Save without them", "Keep editing"],
      });

      await press(el, "Keep editing");
      expect(inside(el)._confirmPanelOpen).toBe(false);
      expect(writes()).toEqual([]);
      expect(textOf(editor)).toContain("Words");
      expect(editor._attachments.map((item) => item.status)).toEqual([
        "done",
        "error",
      ]);

      await send(el, "draft");
      await press(el, "Save without them");
      expect(writes()).toHaveLength(1);
      const post = [...server.posts.values()].at(-1);
      expect(post).toMatchObject({
        status: "draft",
        attachments: ["med_kept"],
      });
      expect(post?.body).toContain("Words");
    });

    it("saves a draft in one step when nothing failed", async () => {
      const { el } = await newPost();
      write(el, "Words");
      await attach(el, ["kept.jpg"]);
      transfers.get("kept.jpg")?.finish("med_kept");
      await settle();
      await send(el, "draft");
      expect(inside(el)._confirmPanelOpen).toBe(false);
      expect([...server.posts.values()]).toMatchObject([
        { status: "draft", attachments: ["med_kept"] },
      ]);
    });

    describe("and saving is the answer on the way out", () => {
      const isOpen = (el: JantComposeDialog) =>
        el.closest("dialog")?.open === true;
      const draftsOpen = (el: JantComposeDialog) =>
        (el as unknown as { _draftsPanelOpen: boolean })._draftsPanelOpen;
      const ways: [string, (el: JantComposeDialog) => void][] = [
        ["closing the composer", (el) => el.requestClose()],
        [
          "opening Drafts",
          (el) =>
            (
              el as unknown as { _handleDraftButtonClick: () => void }
            )._handleDraftButtonClick(),
        ],
      ];

      it.each(ways)("asks once more when %s", async (name, leave) => {
        const { el, editor } = await openWithFailed(newPost);
        leave(el);
        await settle();
        expect(sheet(el).title).toBe("Save to drafts?");
        await press(el, "Save");
        expect(writes()).toEqual([]);
        expect(sheet(el)).toEqual({
          title: "Some files didn't upload",
          subtitle: "Retry or remove them, or save without them.",
          buttons: ["Save without them", "Don't save", "Keep editing"],
        });

        // Back to the composer, not to the sheet before this one.
        await press(el, "Keep editing");
        expect(inside(el)._confirmPanelOpen).toBe(false);
        expect(isOpen(el)).toBe(true);
        expect(editor._attachments).toHaveLength(2);

        leave(el);
        await settle();
        await press(el, "Save");
        await press(el, "Save without them");
        expect(writes()).toHaveLength(1);
        expect([...server.posts.values()]).toMatchObject([
          { status: "draft", attachments: ["med_kept"] },
        ]);
        expect(inside(el)._confirmPanelOpen).toBe(false);
        expect(draftsOpen(el)).toBe(name === "opening Drafts");
      });

      it.each(ways)(
        "can still leave without saving when %s",
        async (name, leave) => {
          const { el } = await newPost();
          await settle();
          // The only photo failed, so there is no draft to save.
          await attachFailed(el);
          leave(el);
          await settle();
          await press(el, "Save");
          expect(sheet(el)).toMatchObject({
            subtitle: "The draft would be empty without them.",
            buttons: ["Don't save", "Keep editing"],
          });

          await press(el, "Don't save");
          expect(writes()).toEqual([]);
          expect(inside(el)._confirmPanelOpen).toBe(false);
          expect(backups()).toEqual([]);
          expect(isOpen(el)).toBe(name === "opening Drafts");
          expect(draftsOpen(el)).toBe(name === "opening Drafts");
        },
      );

      it("leaves the compose page only once the draft is saved", async () => {
        const { el } = await openWithFailed(newPostPage);
        el.requestCloseAndLeave();
        await settle();
        await press(el, "Save");
        await press(el, "Keep editing");
        await send(el, "draft");
        await press(el, "Keep editing");
        expect(globalThis.location.assign).not.toHaveBeenCalled();

        el.requestCloseAndLeave();
        await settle();
        await press(el, "Save");
        await press(el, "Save without them");
        expect(writes()).toHaveLength(1);
        expect(globalThis.location.assign).toHaveBeenCalledTimes(1);
      });
    });

    it("asks about an image in the text before a draft is saved without it", async () => {
      const { el } = await newPost();
      write(el, "Words");
      await settle();
      await (
        await insertInline(el)
      )();
      await send(el, "draft");
      expect(writes()).toEqual([]);
      await press(el, "Save without them");
      const [post] = server.posts.values();
      expect(post).toMatchObject({ status: "draft" });
      expect(post?.body).toContain("Words");
      expect(post?.body).not.toContain("blob:");
    });

    it("asks nothing once the retry went through", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Words");
      await attachFailed(el);
      await send(el);
      await press(el, "Keep editing");

      el.querySelector<HTMLElement>(".compose-attachment-retry")?.click();
      await settle();
      transfers.get("lost.jpg")?.finish("med_found");
      await settle();
      await send(el);
      expect([...server.posts.values()]).toMatchObject([
        { status: "published", attachments: ["med_found"] },
      ]);
    });

    it("asks about an image in the text, and leaves it out only when told to", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Words");
      await settle();
      await (
        await insertInline(el)
      )();
      expect(textOf(editorsOf(el)[0])).toContain("blob:");

      await send(el);
      expect(writes()).toEqual([]);
      await press(el, "Publish without them");
      const [post] = server.posts.values();
      expect(post).toMatchObject({ status: "published" });
      expect(post?.body).toContain("Words");
      expect(post?.body).not.toContain("blob:");
    });

    it.each(["attached", "in the text"])(
      "does not offer to publish nothing, with the only photo %s",
      async (where) => {
        const el = await openPage();
        await el.openNew();
        await settle();
        if (where === "attached") await attachFailed(el);
        else await (await insertInline(el))();

        await send(el);
        expect(sheet(el)).toMatchObject({
          subtitle: "The post would be empty without them.",
          buttons: ["Keep editing"],
        });
        await key(editorsOf(el)[0], { key: "Enter" });
        expect(inside(el)._confirmPanelOpen).toBe(false);
        expect(writes()).toEqual([]);
      },
    );

    it("takes Enter as the answer, but not the shortcut still held down", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Words");
      await attachFailed(el);
      const [editor] = editorsOf(el);

      await key(editor, { key: "Enter", ctrlKey: true });
      expect(inside(el)._confirmPanelOpen).toBe(true);
      await key(editor, { key: "Enter", ctrlKey: true, repeat: true });
      expect(inside(el)._confirmPanelOpen).toBe(true);

      // Enter on a focused button presses that button, which here is the
      // browser's doing.
      const back = el.querySelector<HTMLElement>(".compose-confirm-cancel");
      if (back) await key(back, { key: "Enter" });
      expect(writes()).toEqual([]);

      await key(editor, { key: "Escape" });
      expect(inside(el)._confirmPanelOpen).toBe(false);
      expect(writes()).toEqual([]);

      await key(editor, { key: "Enter", ctrlKey: true });
      await key(editor, { key: "Enter" });
      expect(writes()).toHaveLength(1);
    });

    it("asks when the changes are published from the close prompt", async () => {
      publishedPost();
      const el = await openPage();
      await el.openEdit(EDITED);
      await settle();
      write(el, "Words");
      await attachFailed(el);
      el.labels = {
        ...labels,
        confirmEditPublish: "Publish",
      } as ComposeLabels;
      el.requestClose();
      await settle();
      await press(el, "Publish");
      expect(writes()).toEqual([]);
      expect(sheet(el).title).toBe("Some files didn't upload");
    });

    it("keeps a new post as a draft when an image in its text fails after it is sent", async () => {
      const el = await openPage();
      await el.openNew();
      write(el, "Words");
      await settle();
      const fail = await insertInline(el);
      await send(el);
      await fail();
      await settleFailure();
      expect([...server.posts.values()]).toMatchObject([{ status: "draft" }]);
      expect(toastTexts()).toContain("Some uploads failed. Saved as draft.");
    });

    it("reopens an edit when an image in its text fails after it is sent", async () => {
      publishedPost();
      const el = await editWith("New text", []);
      const fail = await insertInline(el);
      await send(el);
      await fail();
      await settleFailure();
      expect(server.posts.get(EDITED)?.body).toContain("New text");
      expect(toastTexts()).toContain(
        "Some files didn't upload. Your text is saved.",
      );
      expect(textOf(editorsOf(el)[0])).toContain("blob:");
      await send(el);
      expect(sheet(el).title).toBe("Some files didn't upload");
    });
  });

  it("still restores a backup written before posts had IDs of their own", async () => {
    globalThis.localStorage.setItem(
      "jant:compose-draft",
      JSON.stringify({
        format: "note",
        title: "",
        bodyJson: doc("From an older version"),
        url: "",
        quoteText: "",
        quoteAuthor: "",
        slug: "",
        visibility: "public",
        rating: 0,
        showTitle: false,
        showRating: false,
        collectionIds: [],
        replyToId: null,
        attachedTexts: [],
        attachmentOrder: ["one", "gone"],
        mediaAttachments: [
          {
            clientId: "one",
            mediaId: "med_one",
            url: "/media/med_one.jpg",
            mimeType: "image/jpeg",
          },
        ],
        savedAt: Date.now() - 1000,
      }),
    );
    const el = await openPage();
    await el.openNew();
    await settle();
    expect(textOf(editorsOf(el)[0])).toContain("From an older version");
    expect(editorsOf(el)[0]._attachments[0]?.mediaId).toBe("med_one");
    inside(el)._saveDraftToStorage();
    expect(backups()).toEqual(["jant:compose-draft"]);
  });
});
