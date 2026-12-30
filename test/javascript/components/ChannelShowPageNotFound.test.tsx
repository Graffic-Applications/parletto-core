/**
 * The API answers 404 for private channels and DMs
 * the user isn't (or is no longer) a member of. The channel page must show a
 * clear "Channel not found" state with a way out, not a spinner or a silent
 * failure, both on a deep link and when access is lost while it is open.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChannelShowPage } from "../../../app/javascript/react/components/pages/ChannelShowPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { reportChannelNotFound } from "../../../app/javascript/react/lib/utils/channelAccess";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { show: jest.fn(), unarchive: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { index: jest.fn(), thread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1 },
    issueAssetCookie: () => Promise.resolve(),
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {}, releaseUnreadHold: () => {} }),
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/contexts/ThreadPanelContext", () => ({
  useThreadPanel: () => ({ openThread: () => {}, closeThread: () => {} }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useOrganizationRole: () => ({ data: "member" }),
    useChannels: () => ({ data: [] }),
    useDirectMessages: () => ({ data: [] }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: () => {} }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/layout/Header", () => ({
  Header: () => null,
}));
jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => ({
  MessageForm: () => <div data-testid="message-form" />,
}));
jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));
jest.mock(
  "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel",
  () => ({
    ThreadPanel: () => <div data-testid="thread-panel" />,
  })
);

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const show = channelsService.show as jest.Mock;
const unarchive = channelsService.unarchive as jest.Mock;
const index = messagesService.index as jest.Mock;
const thread = messagesService.thread as jest.Mock;

const notFound = () => new ApiError("Resource not found", 404, null);

const channel = {
  id: 6,
  name: "Secret Plans",
  organization_id: 1,
  archived: false,
  membership: { muted: false },
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ChannelShowPage when the channel is not accessible", () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderAt = (path: string) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id"
                element={<ChannelShowPage />}
              />
              <Route
                path="/organizations/:organizationId/channels/:id/threads/:rootId"
                element={<ChannelShowPage />}
              />
              <Route
                path="/organizations/:organizationId"
                element={<div data-testid="home" />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const text = () => container.textContent ?? "";
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === label
    );

  beforeEach(() => {
    // A channel an earlier test loaded would draw from the cache (PCORE-879)
    window.localStorage.clear();
    show.mockReset();
    unarchive.mockReset();
    index.mockReset().mockResolvedValue({
      success: true,
      messages: [{ id: 13, channel_id: 6 }],
      has_more: false,
    });
    thread.mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("explains a deep link to a channel the user can't see, without retrying", async () => {
    show.mockRejectedValue(notFound());

    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();

    expect(text()).toContain("Channel not found");
    expect(text()).toContain("it's private and you're not a member");
    expect(show).toHaveBeenCalledTimes(1);
  });

  it("offers a way back home", async () => {
    show.mockRejectedValue(notFound());

    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();
    act(() => button("Back to home")!.click());

    expect(container.querySelector('[data-testid="home"]')).not.toBeNull();
  });

  it("shows the same state for a thread link in such a channel", async () => {
    show.mockRejectedValue(notFound());

    renderAt("/organizations/1/channels/6/threads/13");
    await flush();
    await flush();

    expect(text()).toContain("Channel not found");
    expect(thread).not.toHaveBeenCalled();
  });

  it("switches to the not-found state when access is lost while open", async () => {
    show.mockResolvedValueOnce({ channel });
    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();
    expect(container.querySelector('[data-testid="message-form"]')).not.toBeNull();

    // The user was removed: the next request inside the channel gets a 404
    show.mockRejectedValue(notFound());
    await act(async () => {
      reportChannelNotFound(notFound(), 6);
    });
    await flush();
    await flush();

    expect(text()).toContain("Channel not found");
    expect(container.querySelector('[data-testid="message-form"]')).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("opening a thread after losing access shows the not-found state", async () => {
    // The channel still loads, then the thread request finds access gone
    show.mockResolvedValueOnce({ channel }).mockRejectedValue(notFound());
    thread.mockRejectedValue(notFound());
    renderAt("/organizations/1/channels/6/threads/13");
    await flush();
    await flush();
    await flush();
    await flush();

    expect(thread).toHaveBeenCalledWith(6, 13);
    expect(text()).toContain("Channel not found");
  });

  it("only reports the missing item when the channel is still accessible", async () => {
    show.mockResolvedValue({ channel });
    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();

    await act(async () => {
      reportChannelNotFound(notFound(), 6, "That thread is no longer available.");
    });
    await flush();
    await flush();

    expect(text()).not.toContain("Channel not found");
    expect(toast.error).toHaveBeenCalledWith("That thread is no longer available.");
  });

  it("ignores 404s reported for another channel", async () => {
    show.mockResolvedValue({ channel });
    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();
    show.mockClear();

    await act(async () => {
      reportChannelNotFound(notFound(), 99);
    });
    await flush();

    expect(show).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("explains why a non-owner can't unarchive", async () => {
    show.mockResolvedValue({ channel: { ...channel, archived: true } });
    unarchive.mockRejectedValue(new ApiError("Permission denied", 403, null));
    renderAt("/organizations/1/channels/6");
    await flush();
    await flush();

    await act(async () => {
      button("Undo")!.click();
    });
    await flush();

    expect(toast.error).toHaveBeenCalledWith(
      "Only an organization owner or the person who created this channel can unarchive it."
    );
  });
});
