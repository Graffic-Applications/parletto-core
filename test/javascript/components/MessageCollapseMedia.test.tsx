/**
 * A reader hides a message's images, video or link preview for themselves,
 * as with Slack's collapse chevron (PCORE-903): hidden, the block is one
 * line, "▸ 2 images · Show", and it stays hidden on this device
 * (localStorage per user and organization). Files and voice clips have no
 * toggle.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";
import {
  COLLAPSED_MEDIA_LIMIT,
  collapsedMediaStorageKey,
  setConversationMediaCollapsed,
} from "../../../app/javascript/react/lib/hooks/useCollapsedMedia";
import type { MediaToggleMenuItem } from "../../../app/javascript/react/lib/utils/collapsibleMedia";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOptionalOrganization: () => ({ currentOrganization: { id: 3 } }),
}));

// The menus' item, as Message hands it over
let mockMenuToggle: MediaToggleMenuItem | undefined;
jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: (props: { mediaToggle?: MediaToggleMenuItem }) => {
    mockMenuToggle = props.mediaToggle;
    return null;
  },
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

const figure = (name: string) =>
  `<figure class="attachment attachment--preview attachment--png"><img src="/files/${name}" alt="${name}" class="attachment__preview-image"><a href="/files/${name}" class="attachment__fallback"><figcaption class="attachment__caption"><span class="attachment__name">${name}</span></figcaption></a></figure>`;

const twoImages = `<div>The new logo<div class="attachment-gallery attachment-gallery--2">${figure(
  "logo.png"
)}${figure("logo-dark.png")}</div></div>`;

const message = (extra: Partial<MessageType> = {}): MessageType =>
  ({
    id: 12,
    kind: "message",
    content: twoImages,
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-30T10:00:00Z",
    updated_at: "2026-12-30T10:00:00Z",
    user: { id: 2, name: "Bea" },
    reactions: [],
    ...extra,
  }) as unknown as MessageType;

const KEY = collapsedMediaStorageKey(1, 3);

describe("hiding a message's images, video and link preview", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(element);
    });
  };
  const toggle = () =>
    container.querySelector<HTMLButtonElement>("[data-media-toggle] button");
  const images = () => container.querySelectorAll("img.attachment__preview-image");

  beforeEach(() => {
    window.localStorage.clear();
    mockMenuToggle = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts a toggle before two images, and hides them to one line", () => {
    render(<Message message={message()} />);

    expect(images()).toHaveLength(2);
    expect(toggle()?.getAttribute("aria-expanded")).toBe("true");
    expect(toggle()?.textContent).toBe("2 images");
    expect(toggle()?.title).toBe("Hide 2 images");
    // Before the grid, after the text
    const host = container.querySelector("[data-media-toggle-host]")!;
    expect(host.nextElementSibling?.classList.contains("attachment-gallery")).toBe(true);

    act(() => toggle()!.click());

    expect(images()).toHaveLength(0);
    expect(container.querySelector(".attachment-gallery")).toBeNull();
    expect(container.textContent).toContain("The new logo");
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");
    expect(toggle()?.textContent).toBe("2 images·Show");
    expect(JSON.parse(window.localStorage.getItem(KEY)!)).toEqual([12]);
  });

  it("stays hidden when the message is shown again, and Show brings them back", () => {
    window.localStorage.setItem(KEY, JSON.stringify([12]));
    render(<Message message={message()} />);

    expect(images()).toHaveLength(0);
    expect(toggle()?.getAttribute("aria-expanded")).toBe("false");

    act(() => toggle()!.click());

    expect(images()).toHaveLength(2);
    expect(window.localStorage.getItem(KEY)).toBeNull();
  });

  it("is in the menus as Hide 2 images / Show 2 images", () => {
    render(<Message message={message()} />);
    expect(mockMenuToggle?.label).toBe("Hide 2 images");

    act(() => mockMenuToggle!.onToggle());

    expect(images()).toHaveLength(0);
    expect(mockMenuToggle?.label).toBe("Show 2 images");
  });

  it("shows one image's file name when hidden", () => {
    window.localStorage.setItem(KEY, JSON.stringify([12]));
    render(<Message message={message({ content: `<div>${figure("photo.jpg")}</div>` })} />);

    expect(toggle()?.textContent).toBe("photo.jpg·Show");
    expect(mockMenuToggle?.label).toBe("Show image");
  });

  it("hides a video too", () => {
    const video = `<figure class="attachment attachment--preview attachment--mp4"><video controls><source src="/files/clip.mp4" type="video/mp4"></video><figcaption class="attachment__caption"><span class="attachment__name">clip.mp4</span></figcaption></figure>`;
    render(<Message message={message({ content: `<div>${video}</div>` })} />);
    expect(mockMenuToggle?.label).toBe("Hide video");

    act(() => toggle()!.click());

    expect(container.querySelector("video")).toBeNull();
    expect(toggle()?.textContent).toBe("clip.mp4·Show");
  });

  it("has no toggle for a file or a voice clip", () => {
    const file = `<figure class="attachment attachment--file attachment--pdf"><a href="/files/plan.pdf"><figcaption class="attachment__caption"><span class="attachment__name">plan.pdf</span></figcaption></a></figure>`;
    const audio = `<figure class="attachment attachment--preview attachment--webm"><audio controls><source src="/files/clip.webm" type="audio/webm"></audio><figcaption class="attachment__caption"><span class="attachment__name">clip.webm</span></figcaption></figure>`;
    render(<Message message={message({ content: `<div>${file}${audio}</div>` })} />);

    expect(toggle()).toBeNull();
    expect(mockMenuToggle).toBeUndefined();
  });

  it("hides a link preview to its domain", () => {
    render(
      <Message
        message={message({
          content: '<div>See <a href="https://www.example.com/post">this</a></div>',
          link_preview: { url: "https://www.example.com/post", title: "A post" },
        } as Partial<MessageType>)}
      />
    );
    expect(mockMenuToggle?.label).toBe("Hide preview");
    expect(container.textContent).toContain("A post");

    act(() => toggle()!.click());

    expect(container.textContent).not.toContain("A post");
    expect(toggle()?.textContent).toBe("example.com·Show");
  });

  it("remembers at most the latest ids, dropping the oldest", () => {
    window.localStorage.setItem(
      KEY,
      JSON.stringify(Array.from({ length: COLLAPSED_MEDIA_LIMIT }, (_, i) => i + 100))
    );
    render(<Message message={message()} />);

    act(() => toggle()!.click());

    const ids = JSON.parse(window.localStorage.getItem(KEY)!);
    expect(ids).toHaveLength(COLLAPSED_MEDIA_LIMIT);
    expect(ids[0]).toBe(101);
    expect(ids[ids.length - 1]).toBe(12);
  });

  it("/collapse and /expand hide and show a whole conversation, for this session", () => {
    // Its own channel: the conversation state lasts for the page
    const ownChannel = (id: number) => message({ id, channel_id: 40 });
    const other = message({ id: 14, channel_id: 41 });
    render(
      <>
        <Message message={ownChannel(12)} />
        <Message message={ownChannel(13)} />
        <Message message={other} />
      </>
    );
    expect(images()).toHaveLength(6);

    act(() => setConversationMediaCollapsed(40, true));
    // The other conversation keeps its images
    expect(images()).toHaveLength(2);
    // Session only: nothing stored
    expect(window.localStorage.getItem(KEY)).toBeNull();

    // A message shown since keeps its own state, and stores it as before
    act(() => toggle()!.click());
    expect(images()).toHaveLength(4);

    act(() => setConversationMediaCollapsed(40, false));
    expect(images()).toHaveLength(6);
    act(() => setConversationMediaCollapsed(40, true));
    expect(images()).toHaveLength(2);
    act(() => setConversationMediaCollapsed(40, false));
  });
});
