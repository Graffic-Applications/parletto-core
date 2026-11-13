/**
 * PCORE-222: "Forward" in the message menu opens a dialog to pick a channel
 * or DM the user can post in, with an optional comment, and a forwarded
 * message shows a card of the original, or that it is unavailable.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { ForwardedMessageCard } from "../../../app/javascript/react/components/messages/ForwardedMessageCard";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { search: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { forward: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = {
  id: 12,
  content: "<div>Hello</div>",
  user_id: 2,
  channel_id: 3,
  thread_root_id: null,
  created_at: "2026-10-22T10:00:00Z",
  updated_at: "2026-10-22T10:00:00Z",
  reactions: [],
} as unknown as Message;

const wait = (ms: number) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });

const buttonNamed = (name: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === name || b.textContent?.trim() === name
  );

describe("forwarding a message", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="/organizations/:organizationId/channels/:id" element={element} />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  beforeEach(() => {
    (channelsService.search as jest.Mock).mockReset().mockResolvedValue({
      channels: [{ id: 5, name: "general", kind: "public_channel", score: 50 }],
      direct_messages: [{ id: 9, name: "Ana Lopez", score: 60 }],
    });
    (messagesService.forward as jest.Mock).mockReset().mockResolvedValue({ success: true });
    (toast.success as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("searches postable destinations and forwards with the comment", async () => {
    render(<MessageContextMenu message={message} currentUserId={1} />);
    await openMoreMenu();

    await act(async () => buttonNamed("Forward")!.click());
    await wait(300);

    expect(document.body.textContent).toContain("Forward message");
    expect(channelsService.search).toHaveBeenCalledWith("", { postable: true });
    // Best match first
    const options = Array.from(document.querySelectorAll("ul[aria-label='Forward to'] button"));
    expect(options.map((o) => o.textContent)).toEqual(["Ana Lopez", "general"]);

    await act(async () => (options[0] as HTMLButtonElement).click());
    const textarea = document.querySelector("textarea")!;
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
    act(() => {
      setter.call(textarea, "Have a look");
      textarea.dispatchEvent(new Event("input", { bubbles: true }));
    });

    await act(async () => buttonNamed("Forward to Ana Lopez")!.click());

    expect(messagesService.forward).toHaveBeenCalledWith(12, 9, "Have a look");
    expect(toast.success).toHaveBeenCalledWith("Message forwarded to Ana Lopez");
  });

  it("can't forward until a destination is picked", async () => {
    render(<MessageContextMenu message={message} currentUserId={1} />);
    await openMoreMenu();

    await act(async () => buttonNamed("Forward")!.click());
    await wait(300);

    const submit = Array.from(document.querySelectorAll("button[type='submit']"))[0] as HTMLButtonElement;
    expect(submit.textContent).toBe("Forward");
    expect(submit.disabled).toBe(true);
  });

  it("doesn't offer Forward on a deleted message", async () => {
    render(<MessageContextMenu message={{ ...message, deleted: true }} currentUserId={1} />);
    await openMoreMenu();

    expect(buttonNamed("Forward")).toBeUndefined();
  });

  it("shows the original's author, channel and text, linking to it", () => {
    render(
      <ForwardedMessageCard
        forwarded={{
          available: true,
          id: 40,
          channel_id: 5,
          thread_root_id: 33,
          channel: { id: 5, name: "general", kind: "public_channel" },
          created_at: "2026-10-22T10:00:00Z",
          excerpt: "Release is on Friday",
          user: { id: 2, name: "Ben" },
        }}
      />
    );

    const link = container.querySelector("a[data-testid='forwarded-message']")!;
    expect(link.getAttribute("href")).toBe("/organizations/7/channels/5/threads/33?message=40");
    expect(link.textContent).toContain("Forwarded from #general");
    expect(link.textContent).toContain("Ben");
    expect(link.textContent).toContain("Release is on Friday");
  });

  it("says the original is unavailable when the viewer can't read it", () => {
    render(<ForwardedMessageCard forwarded={{ available: false }} />);

    const card = container.querySelector("[data-testid='forwarded-message']")!;
    expect(card.tagName).toBe("DIV");
    expect(card.textContent).toBe("Original message unavailable");
  });
});
