/**
 * The Files page lists the files shared in the user's channels and DMs,
 * newest first, filtered by channel, person or type, each row linking to
 * its message; Load more asks for the next page with the cursor.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  FilesPage,
  formatFileSize,
  PERSON_FILTER_PLACEHOLDER,
  PERSON_SEARCH_DELAY_MS,
} from "../../../app/javascript/react/components/pages/FilesPage";
import { filesService } from "../../../app/javascript/react/lib/services/files";
import { peopleService } from "../../../app/javascript/react/lib/services/people";

jest.mock("../../../app/javascript/react/lib/services/files", () => ({
  filesService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/people", () => ({
  peopleService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [{ id: 10, name: "general", kind: "public_channel" }] }),
  useDirectMessages: () => ({ data: [{ id: 20, name: "Ada Lovelace", kind: "direct_message" }] }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = filesService.list as jest.Mock;
const listPeople = peopleService.list as jest.Mock;

const file = (id: number, overrides = {}) => ({
  id,
  filename: `file-${id}.pdf`,
  content_type: "application/pdf",
  byte_size: 2048,
  url: `/uploads/organizations/7/files/${id}`,
  download_url: `/uploads/organizations/7/files/${id}`,
  shared_at: new Date().toISOString(),
  message_id: 100 + id,
  thread_root_id: null,
  channel: { id: 10, name: "general", kind: "public_channel" },
  user: { id: 2, name: "Ada Lovelace" },
  ...overrides,
});

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

describe("FilesPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
  const settle = () => wait(0);

  const render = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/organizations/7/files"]}>
            <Routes>
              <Route path="/organizations/7/files" element={<FilesPage />} />
              <Route path="*" element={<Location />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await settle();
  };

  const rows = () => Array.from(container.querySelectorAll("[data-file-row]")) as HTMLElement[];
  const select = (label: string) =>
    container.querySelector(`select[aria-label="${label}"]`) as HTMLSelectElement;

  const choose = async (label: string, value: string) => {
    const element = select(label);
    await act(async () => {
      element.value = value;
      element.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
  };

  const typePerson = async (value: string) => {
    const input = container.querySelector(
      `input[placeholder="${PERSON_FILTER_PLACEHOLDER}"]`
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait(PERSON_SEARCH_DELAY_MS + 20);
    await settle();
  };

  beforeEach(() => {
    list.mockReset();
    listPeople.mockReset();
    list.mockResolvedValue({ files: [file(1), file(2)], has_more: false, next_before: null });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists each file with its name, sharer, channel, time and size", async () => {
    list.mockResolvedValue({
      files: [
        file(1, { filename: "photo.png", content_type: "image/png", byte_size: 1_572_864 }),
        file(2, {
          thread_root_id: 50,
          channel: { id: 20, name: "Ada Lovelace", kind: "direct_message" },
        }),
      ],
      has_more: false,
      next_before: null,
    });
    await render();

    expect(list).toHaveBeenCalledWith({}, undefined);
    const [photo, doc] = rows();
    expect(photo.textContent).toContain("photo.png");
    expect(photo.textContent).toContain("Ada Lovelace");
    expect(photo.textContent).toContain("#general");
    expect(photo.textContent).toContain("1.5 MB");
    // An image shows itself; other files an icon
    expect(photo.querySelector("img")!.getAttribute("src")).toBe("/uploads/organizations/7/files/1");
    expect(doc.querySelector("img")).toBeNull();
    expect(doc.querySelector("svg")).not.toBeNull();
    // A DM is named after the person, a reply says so
    expect(doc.textContent).toContain("Ada Lovelace (thread)");
    expect(doc.textContent).toContain("2.0 KB");
    expect(photo.querySelector("time")!.textContent).toBe("less than a minute ago");
    // Another file's name downloads it; an image's opens the viewer
    expect(doc.querySelector("a[href='/uploads/organizations/7/files/2']")!.textContent).toBe("file-2.pdf");
    expect(photo.querySelector("a[href='/uploads/organizations/7/files/1']")).toBeNull();
  });

  it("an image's thumbnail or name opens it in the image viewer, not a new tab", async () => {
    list.mockResolvedValue({
      files: [file(1, { filename: "photo.png", content_type: "image/png" })],
      has_more: false,
      next_before: null,
    });
    await render();

    const viewer = () => document.querySelector("[data-image-viewer-card] img") as HTMLImageElement | null;
    const [photo] = rows();
    expect(viewer()).toBeNull();

    const name = Array.from(photo.querySelectorAll("button")).find((b) => b.textContent === "photo.png")!;
    await act(async () => name.click());
    expect(viewer()!.getAttribute("src")).toBe("/uploads/organizations/7/files/1");

    await act(async () => (document.querySelector("button[aria-label='Close']") as HTMLButtonElement).click());
    expect(viewer()).toBeNull();

    await act(async () => (photo.querySelector("button[aria-label='View photo.png']") as HTMLButtonElement).click());
    expect(viewer()!.getAttribute("src")).toBe("/uploads/organizations/7/files/1");
  });

  it("the channel link jumps to the message, in its thread for a reply", async () => {
    list.mockResolvedValue({
      files: [file(1), file(2, { thread_root_id: 50 })],
      has_more: false,
      next_before: null,
    });
    await render();

    const [top, reply] = rows();
    expect(top.querySelector("a[title='Open the message']")!.getAttribute("href")).toBe(
      "/organizations/7/channels/10?message=101"
    );
    expect(reply.querySelector("a[title='Open the message']")!.getAttribute("href")).toBe(
      "/organizations/7/channels/10/threads/50?message=102"
    );

    await act(async () => (top.querySelector("a[title='Open the message']") as HTMLAnchorElement).click());
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/10?message=101"
    );
  });

  it("filters by channel or DM and by type", async () => {
    await render();
    const options = Array.from(select("Channel").options).map((o) => o.textContent);
    expect(options).toEqual(["All channels and DMs", "#general", "Ada Lovelace"]);

    await choose("Channel", "20");
    expect(list).toHaveBeenLastCalledWith({ channelId: 20 }, undefined);

    await choose("Type", "images");
    expect(list).toHaveBeenLastCalledWith({ channelId: 20, type: "images" }, undefined);

    list.mockResolvedValue({ files: [], has_more: false, next_before: null });
    await choose("Type", "audio");
    expect(container.textContent).toContain("No files match these filters.");
  });

  it("filters by the person picked from the People directory, and clears it", async () => {
    listPeople.mockResolvedValue({
      people: [
        { id: 3, name: "Grace Hopper", photo_url: null },
        { id: 9, name: "Grace bot", photo_url: null, bot: true },
      ],
      page: 1,
      has_more: false,
    });
    await render();

    await typePerson("gra");
    expect(listPeople).toHaveBeenLastCalledWith("gra");
    const suggestions = Array.from(container.querySelectorAll("[role='option'] button"));
    // Bots share nothing through the composer
    expect(suggestions.map((s) => s.textContent)).toEqual(["Grace Hopper"]);

    await act(async () => (suggestions[0] as HTMLButtonElement).click());
    await settle();
    expect(list).toHaveBeenLastCalledWith({ userId: 3 }, undefined);
    expect(container.textContent).toContain("Shared by Grace Hopper");

    await act(async () =>
      (container.querySelector("button[aria-label='Clear shared by Grace Hopper']") as HTMLButtonElement).click()
    );
    await settle();
    expect(list).toHaveBeenLastCalledWith({}, undefined);
  });

  it("loads the next page with the cursor", async () => {
    list.mockResolvedValueOnce({ files: [file(3), file(2)], has_more: true, next_before: "2" });
    list.mockResolvedValueOnce({ files: [file(1)], has_more: false, next_before: null });
    await render();

    const more = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Load more files"
    )!;
    await act(async () => more.click());
    await settle();

    expect(list).toHaveBeenLastCalledWith({}, "2");
    expect(rows().map((r) => r.getAttribute("data-file-row"))).toEqual(["3", "2", "1"]);
    expect(Array.from(container.querySelectorAll("button")).some((b) => b.textContent === "Load more files")).toBe(false);
  });

  it("says when there are no files yet, or when loading failed", async () => {
    list.mockResolvedValue({ files: [], has_more: false, next_before: null });
    await render();
    expect(container.textContent).toContain("No files yet.");

    act(() => root.unmount());
    root = createRoot(container);
    list.mockRejectedValue(new Error("boom"));
    await render();
    expect(container.textContent).toContain("Files could not be loaded.");
  });

  it("formats sizes", () => {
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(2048)).toBe("2.0 KB");
    expect(formatFileSize(150 * 1024)).toBe("150 KB");
    expect(formatFileSize(12 * 1024 * 1024)).toBe("12 MB");
  });
});
