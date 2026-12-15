// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { openShareDialogMock, warmShareImageMock } = vi.hoisted(() => ({
  openShareDialogMock: vi.fn<
    (
      fetchCard: () => Promise<string>,
      returnFocus?: HTMLElement | null,
    ) => Promise<void>
  >(async () => {}),
  warmShareImageMock: vi.fn(),
}));

vi.mock("../share-launch.js", () => ({
  openShareDialog: openShareDialogMock,
  warmShareImage: warmShareImageMock,
}));

const registered: Array<
  [string, Parameters<typeof document.addEventListener>[1]]
> = [];

beforeEach(async () => {
  vi.resetModules();
  openShareDialogMock.mockReset();
  warmShareImageMock.mockReset();

  const origAdd = document.addEventListener.bind(document);
  vi.spyOn(document, "addEventListener").mockImplementation(
    (type, listener, options) => {
      registered.push([type, listener]);
      return origAdd(type, listener, options);
    },
  );
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("<div data-share-card></div>")),
  );

  await import("../publishing-share.js");
});

afterEach(() => {
  for (const [type, listener] of registered.splice(0)) {
    document.removeEventListener(type, listener);
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

describe("publishing-share", () => {
  it("opens the share dialog with a fetcher for the button's card URL", async () => {
    document.body.innerHTML = `
      <button type="button" data-publishing-share="/settings/publishing/card?year=2025">
        <span class="label">Share as image</span>
      </button>
    `;
    const button = document.querySelector<HTMLButtonElement>(
      "[data-publishing-share]",
    )!;
    const label = button.querySelector<HTMLElement>(".label")!;

    label.dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(openShareDialogMock).toHaveBeenCalledTimes(1);
    const [fetchCard, returnFocus] = openShareDialogMock.mock.calls[0]!;
    expect(returnFocus).toBe(button);

    const html = await fetchCard();
    expect(fetch).toHaveBeenCalledWith("/settings/publishing/card?year=2025");
    expect(html).toBe("<div data-share-card></div>");
  });

  it("throws when the card response is not ok", async () => {
    vi.mocked(fetch).mockResolvedValueOnce(
      new Response("Unauthorized", { status: 401 }),
    );
    document.body.innerHTML = `<button type="button" data-publishing-share="/settings/publishing/card?year=2025"></button>`;
    const button = document.querySelector<HTMLButtonElement>(
      "[data-publishing-share]",
    )!;

    button.click();
    const [fetchCard] = openShareDialogMock.mock.calls[0]!;
    await expect(fetchCard()).rejects.toThrow("HTTP 401");
  });

  it("warms the share bundle once when pointer or focus reaches the button", () => {
    document.body.innerHTML = `
      <button type="button" id="other">Other</button>
      <button type="button" data-publishing-share="/settings/publishing/card?year=2025">Share</button>
    `;
    const other = document.querySelector<HTMLButtonElement>("#other")!;
    const share = document.querySelector<HTMLButtonElement>(
      "[data-publishing-share]",
    )!;

    other.dispatchEvent(new Event("pointerover", { bubbles: true }));
    other.click();
    expect(warmShareImageMock).not.toHaveBeenCalled();
    expect(openShareDialogMock).not.toHaveBeenCalled();

    share.dispatchEvent(new Event("pointerover", { bubbles: true }));
    share.dispatchEvent(new Event("focusin", { bubbles: true }));
    expect(warmShareImageMock).toHaveBeenCalledTimes(1);
  });
});
