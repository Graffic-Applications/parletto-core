/**
 * A file row in Files never opens a new tab: a video plays in the app's
 * player; on a phone any other file goes to the share sheet, or downloads in
 * the same tab where the browser can't share files; a long press offers
 * Share, Open message and Copy link.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { SharedFileRow } from "../../../app/javascript/react/components/files/SharedFileRow";
import { PREFETCH_MAX_BYTES } from "../../../app/javascript/react/components/files/FileActionsSheet";
import { SharedFile } from "../../../app/javascript/react/lib/services/files";
import { CLICK_SUPPRESS_MS } from "../../../app/javascript/react/lib/hooks/useLongPress";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), loading: jest.fn(() => 1), dismiss: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const file = (overrides: Partial<SharedFile> = {}): SharedFile => ({
  id: 1,
  filename: "spec.pdf",
  content_type: "application/pdf",
  byte_size: 2048,
  url: "https://assets.example.com/files/abc",
  download_url: "/uploads/organizations/7/files/abc",
  shared_at: new Date().toISOString(),
  message_id: 101,
  thread_root_id: null,
  channel: { id: 10, name: "general", kind: "public_channel" },
  user: { id: 2, name: "Ada Lovelace" },
  ...overrides,
});

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

describe("SharedFileRow", () => {
  let container: HTMLDivElement;
  let root: Root;
  let phone: boolean;
  const originalMatchMedia = window.matchMedia;
  const originalFetch = global.fetch;
  let anchorClicks: HTMLAnchorElement[];

  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

  const render = async (shared: SharedFile) => {
    await act(async () =>
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/files"]}>
          <Routes>
            <Route
              path="/organizations/7/files"
              element={
                <ul>
                  <SharedFileRow file={shared} organizationId={7} />
                </ul>
              }
            />
            <Route path="*" element={<Location />} />
          </Routes>
        </MemoryRouter>
      )
    );
  };

  const row = () => container.querySelector("[data-file-row]") as HTMLElement;
  const button = (text: string, scope: ParentNode = row()) =>
    Array.from(scope.querySelectorAll("button")).find((b) => b.textContent === text) as
      | HTMLButtonElement
      | undefined;
  const sheet = () => document.querySelector("[data-file-actions]") as HTMLElement | null;

  const touch = (type: string, target: Element) => {
    const point = { clientX: 30, clientY: 30 };
    target.dispatchEvent(
      Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
        touches: type === "touchend" ? [] : [point],
        changedTouches: [point],
      })
    );
  };

  const longPress = async (target: Element) => {
    jest.useFakeTimers();
    try {
      act(() => touch("touchstart", target));
      act(() => jest.advanceTimersByTime(600));
      act(() => touch("touchend", target));
      // Past the swallowed compatibility click
      act(() => jest.advanceTimersByTime(CLICK_SUPPRESS_MS + 50));
    } finally {
      jest.useRealTimers();
    }
  };

  const allowSharing = () => {
    const share = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { share, canShare: jest.fn(() => true) });
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      blob: () => Promise.resolve(new Blob(["%PDF"], { type: "application/pdf" })),
    }) as unknown as typeof fetch;
    return share;
  };

  beforeEach(() => {
    phone = true;
    window.matchMedia = jest.fn((query: string) => ({
      matches: query === "(max-width: 639px)" && phone,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
    anchorClicks = [];
    jest.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      anchorClicks.push(this);
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
    global.fetch = originalFetch;
    delete (navigator as { share?: unknown }).share;
    delete (navigator as { canShare?: unknown }).canShare;
    jest.restoreAllMocks();
  });

  it("plays a video in the app's player, from its name or its thumbnail", async () => {
    phone = false;
    await render(file({ filename: "demo.mp4", content_type: "video/mp4" }));
    const player = () => document.querySelector("[data-media-player]") as HTMLVideoElement | null;

    // No download link to a new tab
    expect(row().querySelector("a[target='_blank']")).toBeNull();
    await act(async () => button("demo.mp4")!.click());
    expect(player()!.getAttribute("src")).toBe("https://assets.example.com/files/abc");
    expect(player()!.hasAttribute("crossorigin")).toBe(false);

    await act(async () => (document.querySelector("button[aria-label='Close']") as HTMLButtonElement).click());
    expect(player()).toBeNull();

    await act(async () => (row().querySelector("button[aria-label='Play demo.mp4']") as HTMLButtonElement).click());
    expect(player()).not.toBeNull();
  });

  it("keeps the download link for other files on a computer", async () => {
    phone = false;
    await render(file());
    const link = row().querySelector("a[download]") as HTMLAnchorElement;
    expect(link.textContent).toBe("spec.pdf");
    expect(link.getAttribute("href")).toBe("https://assets.example.com/files/abc");
  });

  it("on a phone, hands a PDF to the share sheet", async () => {
    const share = allowSharing();
    await render(file());
    expect(row().querySelector("a[download]")).toBeNull();

    await act(async () => button("spec.pdf")!.click());
    await settle();

    expect(global.fetch).toHaveBeenCalledWith("https://assets.example.com/files/abc", { credentials: "include" });
    const shared = share.mock.calls[0][0].files[0] as File;
    expect(shared.name).toBe("spec.pdf");
    expect(anchorClicks).toEqual([]);
  });

  it("on a phone that can't share files, downloads it in the same tab from the app's link", async () => {
    await render(file());
    await act(async () => button("spec.pdf")!.click());
    await settle();

    expect(anchorClicks).toHaveLength(1);
    expect(anchorClicks[0].getAttribute("href")).toBe("/uploads/organizations/7/files/abc");
    expect(anchorClicks[0].download).toBe("spec.pdf");
    expect(anchorClicks[0].target).toBe("");
  });

  it("downloads instead when the share sheet refuses", async () => {
    const share = allowSharing();
    share.mockRejectedValue(Object.assign(new Error("no gesture"), { name: "NotAllowedError" }));
    await render(file());
    await act(async () => button("spec.pdf")!.click());
    await settle();

    expect(share).toHaveBeenCalled();
    expect(anchorClicks.map((a) => a.getAttribute("href"))).toEqual(["/uploads/organizations/7/files/abc"]);
  });

  it("a long press offers Share, Open message and Copy link", async () => {
    const share = allowSharing();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    await render(file({ thread_root_id: 50 }));

    await longPress(row());
    await settle();
    expect(sheet()!.textContent).toContain("spec.pdf");
    const labels = Array.from(sheet()!.querySelectorAll("button")).map((b) => b.textContent);
    expect(labels).toEqual(["", "Share", "Open message", "Copy link"]);

    // The file was fetched when the sheet opened, so Share opens at once
    await act(async () => button("Share", sheet()!)!.click());
    expect(share).toHaveBeenCalledTimes(1);

    await longPress(row());
    await act(async () => button("Copy link", sheet()!)!.click());
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/uploads/organizations/7/files/abc`);

    await longPress(row());
    await act(async () => button("Open message", sheet()!)!.click());
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/10/threads/50?message=101"
    );
  });

  it("doesn't prefetch a big file when the sheet opens; Share fetches it on tap", async () => {
    const share = allowSharing();
    await render(file({ filename: "talk.mp4", content_type: "video/mp4", byte_size: PREFETCH_MAX_BYTES + 1 }));

    await longPress(row());
    await settle();
    expect(global.fetch).not.toHaveBeenCalled();

    await act(async () => button("Share", sheet()!)!.click());
    await settle();
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(share).toHaveBeenCalledTimes(1);
  });

  it("copies the link where the clipboard API is denied, as in Android's web view", async () => {
    const writeText = jest.fn().mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    Object.assign(navigator, { clipboard: { writeText } });
    let copied: string | null = null;
    const execCommand = jest.fn(() => {
      copied = (document.querySelector("textarea") as HTMLTextAreaElement).value;
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    const { toast } = jest.requireMock("sonner");
    toast.success.mockClear();
    try {
      await render(file());
      await longPress(row());
      await act(async () => button("Copy link", sheet()!)!.click());
      await settle();

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(copied).toBe(`${window.location.origin}/uploads/organizations/7/files/abc`);
      expect(toast.success).toHaveBeenCalledWith("Link copied");
      expect(document.querySelector("textarea")).toBeNull();
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });

  it("offers Download in the sheet where the browser can't share files", async () => {
    await render(file());
    await longPress(row());
    await act(async () => button("Download", sheet()!)!.click());
    await settle();
    expect(anchorClicks.map((a) => a.getAttribute("href"))).toEqual(["/uploads/organizations/7/files/abc"]);
  });

  it("no long-press sheet on a computer", async () => {
    phone = false;
    await render(file());
    await longPress(row());
    expect(sheet()).toBeNull();
  });
});
