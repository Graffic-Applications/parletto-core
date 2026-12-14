/**
 * A message shows its sender's photo from message.user.photo_url, which
 * live messages carry too (PCORE-604). A photo that fails to load, such as
 * an expired link after a long session, falls back to the initial rather
 * than a blank circle.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { Message } from "../../../app/javascript/react/components/messages/Message";
import type { Message as MessageType } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/components/messages/MessageContextMenu", () => ({
  MessageContextMenu: () => null,
}));

jest.mock("../../../app/javascript/react/components/ui/UserPopover", () => ({
  UserPopover: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock("../../../app/javascript/react/components/messages/MessageBottomSheet", () => ({
  MessageBottomSheet: () => null,
}));

const PHOTO = "/uploads/users/2/photos/pat.png";

// As a new_message broadcast's message: no deleted or reactions fields
const liveMessage = (photoUrl: string | undefined): MessageType =>
  ({
    id: 42,
    content: "<div>Just arrived</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-12-13T10:00:00Z",
    updated_at: "2026-12-13T10:00:00Z",
    user: { id: 2, name: "Pat", photo_url: photoUrl },
  }) as unknown as MessageType;

describe("a message's avatar", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (message: MessageType) =>
    act(() => {
      root.render(<Message message={message} currentUserId={1} />);
    });

  const avatar = () => container.querySelector<HTMLImageElement>('img[alt="Pat"]');

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the sender's photo from a live message", () => {
    render(liveMessage(PHOTO));

    expect(avatar()?.getAttribute("src")).toBe(PHOTO);
  });

  it("shows the initial when the photo fails to load", () => {
    render(liveMessage(PHOTO));

    act(() => {
      avatar()!.dispatchEvent(new Event("error"));
    });

    expect(avatar()).toBeNull();
    expect(container.textContent).toContain("P");
  });

  it("shows a new photo URL again after an earlier one failed", () => {
    render(liveMessage(PHOTO));
    act(() => {
      avatar()!.dispatchEvent(new Event("error"));
    });

    render(liveMessage("/uploads/users/2/photos/pat-new.png"));

    expect(avatar()?.getAttribute("src")).toBe("/uploads/users/2/photos/pat-new.png");
  });

  it("shows the initial without a photo", () => {
    render(liveMessage(undefined));

    expect(avatar()).toBeNull();
  });
});
