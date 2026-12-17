/**
 * "Share to…" (PCORE-688): what another app shared, a searchable list of
 * channels and DMs, and the picked conversation's composer taking the items.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ShareRedirect, ShareToPage } from "../../../app/javascript/react/components/pages/ShareToPage";
import {
  readSharedItems,
  sharedText,
  takeSharedItemsFor,
} from "../../../app/javascript/react/lib/utils/sharedItems";
import { insertSharedItems } from "../../../app/javascript/react/lib/hooks/useSharedItemsInComposer";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const mockFocusPopsKeyboard = jest.fn(() => false);
jest.mock("../../../app/javascript/react/lib/utils/browser_detection", () => ({
  focusPopsKeyboard: () => mockFocusPopsKeyboard(),
}));

const mockLoadPage = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: (path: string) => mockLoadPage(path),
}));

const mockUploadShareStash = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/shareStash", () => ({
  uploadShareStash: (...args: unknown[]) => mockUploadShareStash(...args),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({
    data: [
      { id: 3, name: "general", kind: "public_channel" },
      { id: 4, name: "design", kind: "private_channel" },
      { id: 6, name: "old", kind: "public_channel", archived: true },
    ],
  }),
  useDirectMessages: () => ({
    data: [{ id: 5, name: "Grace", kind: "direct_message" }],
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

const share = (items: Record<string, unknown>) =>
  window.sessionStorage.setItem(
    "parletto:share",
    JSON.stringify({ title: null, text: null, url: null, files: [], errors: [], ...items })
  );

const photo = {
  blob_id: 11,
  sgid: "sgid-11",
  filename: "beach.png",
  url: "https://cdn.example/beach.png",
  content_type: "image/png",
  byte_size: 2048,
};

describe("ShareToPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.sessionStorage.clear();
    mockFocusPopsKeyboard.mockReturnValue(false);
    mockUploadShareStash.mockReset();
    mockUploadShareStash.mockResolvedValue(null);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = () =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/share"]}>
          <Routes>
            <Route path="/organizations/:organizationId/share" element={<ShareToPage />} />
            <Route path="*" element={null} />
          </Routes>
          <Location />
        </MemoryRouter>
      );
    });

  const rows = () =>
    Array.from(container.querySelectorAll("ul[aria-label='Conversations'] button")).map(
      (button) => button.textContent
    );

  const search = (value: string) => {
    const input = container.querySelector<HTMLInputElement>("input[type='search']")!;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  it("shows the shared files and text, and lists open channels and DMs", () => {
    share({ organization_id: 7, text: "Look at this", files: [photo] });
    render();

    const items = container.querySelector("section[aria-label='Shared items']")!;
    expect(items.textContent).toContain("beach.png");
    expect(items.textContent).toContain("2 KB");
    expect(items.textContent).toContain("Look at this");
    expect(rows()).toEqual(["general", "design", "Grace"]);
  });

  it("uploads a new share the service worker kept, then lists it", async () => {
    let finish: (items: unknown) => void = () => {};
    mockUploadShareStash.mockImplementation(
      (_organizationId: number, onUploading: () => void) => {
        onUploading();
        return new Promise((resolve) => {
          finish = resolve;
        });
      }
    );
    render();

    expect(mockUploadShareStash).toHaveBeenCalledWith(7, expect.any(Function));
    expect(container.querySelector("[role='status']")!.textContent).toBe("Uploading…");
    expect(container.querySelector("ul[aria-label='Conversations']")).toBeNull();

    await act(async () => {
      finish({
        organization_id: 7,
        title: null,
        text: "Fresh",
        url: null,
        files: [photo],
        errors: ["big.mov: File size must be less than 50MB"],
      });
    });

    expect(container.textContent).not.toContain("Uploading…");
    expect(container.textContent).toContain("beach.png");
    expect(container.querySelector("[role='alert']")!.textContent).toContain("big.mov");
    expect(rows()).toEqual(["general", "design", "Grace"]);
    // Kept for a reload and for the composer
    expect(readSharedItems()?.files).toEqual([photo]);
  });

  it("searches channels and people", () => {
    share({ url: "https://example.com" });
    render();

    search("gra");
    expect(rows()).toEqual(["Grace"]);

    search("nobody");
    expect(rows()).toEqual([]);
    expect(container.textContent).toContain('No channels or people match "nobody"');
  });

  it("opens the picked conversation with the items marked for its composer", () => {
    share({ organization_id: 7, text: "Look", files: [photo] });
    render();

    const grace = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Grace"
    )!;
    act(() => grace.click());

    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/5"
    );
    expect(takeSharedItemsFor(3)).toBeNull();
    expect(takeSharedItemsFor(5)?.files).toEqual([photo]);
    expect(readSharedItems()).toBeNull();
  });

  it("says there is nothing to share without items", () => {
    render();
    expect(container.textContent).toContain("Nothing to share");
    expect(container.querySelector("ul[aria-label='Conversations']")).toBeNull();
  });

  it("drops files stored in another organization, keeping the text", () => {
    share({ organization_id: 8, text: "Hello", files: [photo] });
    render();
    expect(container.textContent).not.toContain("beach.png");
    expect(container.textContent).toContain("Hello");
  });

  it("shows why files were not kept", () => {
    share({ text: "Hi", errors: ["big.mov: File size must be less than 50MB"] });
    render();
    expect(container.querySelector("[role='alert']")!.textContent).toContain("big.mov");
  });

  it("focuses the search on desktop, not on phones", () => {
    share({ text: "Hi" });
    render();
    expect(document.activeElement).toBe(container.querySelector("input[type='search']"));

    act(() => root.unmount());
    root = createRoot(container);
    mockFocusPopsKeyboard.mockReturnValue(true);
    (document.activeElement as HTMLElement | null)?.blur();
    render();
    expect(document.activeElement).not.toBe(container.querySelector("input[type='search']"));
  });

  it("leaves with Back and forgets the items", () => {
    share({ text: "Hi" });
    render();
    const back = container.querySelector<HTMLButtonElement>("button[aria-label]")!;
    act(() => back.click());
    expect(readSharedItems()).toBeNull();
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7"
    );
  });
});

// Sign-in sends you back to /share, which only the server can resolve to an
// organization's screen (PCORE-691); the client routes had none, so it fell
// through to the dashboard
describe("ShareRedirect", () => {
  it("loads /share from the server", () => {
    const container = document.createElement("div");
    const root = createRoot(container);
    act(() => {
      root.render(<ShareRedirect />);
    });
    expect(mockLoadPage).toHaveBeenCalledWith("/share");
    act(() => root.unmount());
  });
});

describe("sharedText", () => {
  const base = { title: null, text: null, url: null, files: [], errors: [] };

  it("joins text and link, each once", () => {
    expect(sharedText({ ...base, text: "Read this", url: "https://a.example" })).toBe(
      "Read this\nhttps://a.example"
    );
    expect(
      sharedText({ ...base, text: "Read https://a.example", url: "https://a.example" })
    ).toBe("Read https://a.example");
  });

  it("uses the title only without text", () => {
    expect(sharedText({ ...base, title: "A page", url: "https://a.example" })).toBe(
      "A page\nhttps://a.example"
    );
    expect(sharedText({ ...base, title: "A page", text: "Body" })).toBe("Body");
  });
});

describe("insertSharedItems", () => {
  class FakeAttachment {
    constructor(public attributes: Record<string, unknown>) {}
  }

  it("inserts the text, then each file as an uploaded attachment", () => {
    const calls: unknown[] = [];
    const editor = {
      editor: {
        getDocument: () => ({ getLength: () => 1, toString: () => "\n" }),
        setSelectedRange: jest.fn(),
        insertString: (value: string) => calls.push(["string", value]),
        insertLineBreak: () => calls.push(["break"]),
        insertAttachment: (attachment: FakeAttachment) =>
          calls.push(["attachment", attachment.attributes]),
      },
    } as unknown as TrixEditorElement;
    (window as unknown as { Trix: unknown }).Trix = { Attachment: FakeAttachment };

    insertSharedItems(editor, {
      title: null,
      text: "Look",
      url: null,
      files: [photo],
      errors: [],
    });

    expect(calls).toEqual([
      ["string", "Look"],
      ["break"],
      [
        "attachment",
        {
          sgid: "sgid-11",
          url: "https://cdn.example/beach.png",
          href: "https://cdn.example/beach.png",
          contentType: "image/png",
          filename: "beach.png",
          filesize: 2048,
          "data-trix-blob-id": 11,
        },
      ],
    ]);
  });
});
