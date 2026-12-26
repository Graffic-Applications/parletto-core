/**
 * "Copy link" in the message menu copies the message's absolute
 * URL, and the mentions list links to the exact message.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { MentionsPage } from "../../../app/javascript/react/components/pages/MentionsPage";
import { activityService } from "../../../app/javascript/react/lib/services/activity";
import type { Message } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

jest.mock("../../../app/javascript/react/lib/services/activity", () => ({
  activityService: { list: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("message links", () => {
  let container: HTMLDivElement;
  let root: Root;
  const writeText = jest.fn();

  const renderInChannel = (element: React.ReactElement) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <Routes>
            <Route path="/organizations/:organizationId/channels/:id" element={element} />
            <Route path="/organizations/:organizationId/mentions" element={element} />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const copyButton = () =>
    Array.from(document.querySelectorAll("button")).find(
      (b) => b.getAttribute("aria-label") === "Copy link" || b.textContent === "Copy link"
    );

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("copies the absolute channel URL of a top-level message", async () => {
    renderInChannel(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/organizations/7/channels/3?message=12`
    );
    expect(toast.success).toHaveBeenCalledWith("Link copied");
  });

  it("copies the thread URL of a reply", async () => {
    renderInChannel(
      <MessageContextMenu message={message({ id: 15, thread_root_id: 12 })} inThreadPanel />
    );
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/organizations/7/channels/3/threads/12?message=15`
    );
  });

  it("says so when the clipboard refuses", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderInChannel(<MessageContextMenu message={message()} />);
    await openMoreMenu();

    await act(async () => copyButton()!.click());

    expect(toast.error).toHaveBeenCalledWith("Couldn't copy the link");
  });

  it("copies the link where the clipboard API is denied, as in Android's web view", async () => {
    writeText.mockRejectedValue(Object.assign(new Error("denied"), { name: "NotAllowedError" }));
    let copied: string | undefined;
    const execCommand = jest.fn(() => {
      copied = document.querySelector("textarea")?.value;
      return true;
    });
    Object.defineProperty(document, "execCommand", { value: execCommand, configurable: true });
    try {
      renderInChannel(<MessageBottomSheet message={message()} isOpen onClose={jest.fn()} />);
      await flush();

      await act(async () => copyButton()!.click());

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(copied).toBe(`${window.location.origin}/organizations/7/channels/3?message=12`);
      expect(toast.success).toHaveBeenCalledWith("Link copied");
      expect(toast.error).not.toHaveBeenCalled();
      expect(document.querySelector("textarea")).toBeNull();
    } finally {
      delete (document as { execCommand?: unknown }).execCommand;
    }
  });

  it("offers Copy link in the mobile bottom sheet too", async () => {
    const onClose = jest.fn();
    renderInChannel(<MessageBottomSheet message={message()} isOpen onClose={onClose} />);
    await flush();

    await act(async () => copyButton()!.click());

    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/organizations/7/channels/3?message=12`
    );
  });

  it("has no Copy link outside an organization's pages", () => {
    act(() => {
      root.render(
        <MemoryRouter>
          <MessageContextMenu message={message()} />
        </MemoryRouter>
      );
    });

    expect(copyButton()).toBeUndefined();
  });

  it("links each mention to its message, in its thread for a reply", async () => {
    (activityService.list as jest.Mock).mockResolvedValue({
      items: [
        {
          kind: "mention",
          id: 1,
          created_at: "2026-10-22T10:00:00Z",
          user: { id: 2, name: "Bea" },
          message: {
            id: 12,
            thread_root_id: null,
            content: "Hi",
            created_at: "2026-10-22T10:00:00Z",
            channel: { id: 3, name: "general", kind: "public_channel" },
          },
        },
        {
          kind: "mention",
          id: 2,
          created_at: "2026-10-22T10:00:00Z",
          user: { id: 2, name: "Bea" },
          message: {
            id: 15,
            thread_root_id: 12,
            content: "Hi again",
            created_at: "2026-10-22T10:00:00Z",
            channel: { id: 3, name: "general", kind: "public_channel" },
          },
        },
      ],
    });

    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/mentions"]}>
          <Routes>
            <Route path="/organizations/:organizationId/mentions" element={<MentionsPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();

    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/organizations/7/channels/3?message=12",
      "/organizations/7/channels/3/threads/12?message=15",
    ]);
  });
});
