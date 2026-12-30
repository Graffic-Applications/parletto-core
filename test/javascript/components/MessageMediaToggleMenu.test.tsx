/**
 * "Hide 2 images" / "Show 2 images" in the message menus (More actions, the
 * phone's long-press sheet), for any reader, on their device (PCORE-903).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 7,
  content: '<div>See <a href="https://example.com/post">this</a></div>',
  user_id: 1,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  reactions: [],
  link_preview: { url: "https://example.com/post", title: "A post" },
} as unknown as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("Hide / Show media in the message menus", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(<MemoryRouter>{element}</MemoryRouter>);
    });
  };

  const item = (label: string) =>
    Array.from(document.querySelectorAll<HTMLElement>("button, [role='menuitem']")).find(
      (b) => b.textContent?.trim() === label
    );

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is in More actions when given, and toggles", async () => {
    const onToggle = jest.fn();
    render(
      <MessageContextMenu
        message={message}
        currentUserId={2}
        mediaToggle={{ label: "Hide 2 images", collapsed: false, onToggle }}
      />
    );
    await openMoreMenu();

    await act(async () => item("Hide 2 images")!.click());

    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("is in the long-press sheet when given, and closes the sheet", async () => {
    const onToggle = jest.fn();
    const onClose = jest.fn();
    render(
      <MessageBottomSheet
        message={message}
        currentUserId={2}
        isOpen
        onClose={onClose}
        mediaToggle={{ label: "Show preview", collapsed: true, onToggle }}
      />
    );
    await flush();

    await act(async () => item("Show preview")!.click());

    expect(onToggle).toHaveBeenCalledTimes(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 350));
    });
    expect(onClose).toHaveBeenCalled();
  });

  it("isn't in the long-press sheet without it", async () => {
    render(<MessageBottomSheet message={message} currentUserId={2} isOpen onClose={jest.fn()} />);
    await flush();

    expect(item("Hide preview")).toBeUndefined();
    expect(item("Show preview")).toBeUndefined();
  });
});
