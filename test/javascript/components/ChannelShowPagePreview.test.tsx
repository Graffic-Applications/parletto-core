/**
 * A public channel the user hasn't joined opens as a read-only
 * preview, with a Join bar where the composer goes. Joining swaps in the
 * composer in place.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { ChannelShowPage } from "../../../app/javascript/react/components/pages/ChannelShowPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { show: jest.fn(), join: jest.fn(), visit: jest.fn() },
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
// Shows whether the message would render read-only
jest.mock("../../../app/javascript/react/components/messages/Message", () => {
  const { useContext } = jest.requireActual("react");
  const { ChannelPreviewContext } = jest.requireActual(
    "../../../app/javascript/react/contexts/ChannelPreviewContext"
  );
  return {
    Message: ({ message }: { message: Message }) => {
      const readOnly = useContext(ChannelPreviewContext);
      return (
        <div data-message-id={message.id} data-read-only={String(readOnly)} />
      );
    },
  };
});
jest.mock(
  "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel",
  () => ({
    ThreadPanel: () => <div data-testid="thread-panel" />,
  })
);

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const show = channelsService.show as jest.Mock;
const join = channelsService.join as jest.Mock;
const visit = channelsService.visit as jest.Mock;
const index = messagesService.index as jest.Mock;

const channel = {
  id: 6,
  name: "launch",
  kind: "public_channel",
  organization_id: 1,
  archived: false,
};
const preview = { ...channel, is_member: false, membership: null };
const joined = { ...channel, is_member: true, membership: { muted: false } };

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ChannelShowPage previewing a public channel", () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderPage = () => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={["/organizations/1/channels/6"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id"
                element={<ChannelShowPage />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const joinBar = () => container.querySelector('[aria-label="Join channel"]');
  const composer = () => container.querySelector('[data-testid="message-form"]');
  const message = () => container.querySelector('[data-message-id="13"]');
  const button = (label: string) =>
    Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === label
    );

  beforeEach(() => {
    show.mockReset();
    join.mockReset();
    visit.mockReset().mockResolvedValue(undefined);
    index.mockReset().mockResolvedValue({
      success: true,
      messages: [{ id: 13, channel_id: 6 }],
      has_more: false,
    });
    (toast.success as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the messages read-only with a Join bar instead of the composer", async () => {
    show.mockResolvedValue({ channel: preview, messages: [] });
    renderPage();
    await flush();
    await flush();

    expect(joinBar()?.textContent).toContain(
      "You're previewing this channel. Join it to post, reply and react."
    );
    expect(composer()).toBeNull();
    expect(message()?.getAttribute("data-read-only")).toBe("true");
    // A preview isn't where switching back to the organization goes (PCORE-619)
    expect(visit).not.toHaveBeenCalled();
  });

  it("joining swaps in the composer without leaving the page", async () => {
    show.mockResolvedValueOnce({ channel: preview, messages: [] });
    join.mockResolvedValue({ success: true, redirect_url: "/channels/6" });
    renderPage();
    await flush();
    await flush();

    show.mockResolvedValue({ channel: joined, messages: [] });
    await act(async () => {
      button("Join channel")!.click();
    });
    await flush();
    await flush();

    expect(join).toHaveBeenCalledWith(6);
    expect(joinBar()).toBeNull();
    expect(composer()).not.toBeNull();
    expect(message()?.getAttribute("data-read-only")).toBe("false");
    expect(toast.success).toHaveBeenCalledWith("You joined #launch");
    // Joined, it is remembered as the organization's last channel
    expect(visit).toHaveBeenCalledWith(6);
  });

  it("a member gets the composer, as before", async () => {
    show.mockResolvedValue({ channel: joined, messages: [] });
    renderPage();
    await flush();
    await flush();

    expect(joinBar()).toBeNull();
    expect(composer()).not.toBeNull();
    expect(visit).toHaveBeenCalledTimes(1);
    expect(visit).toHaveBeenCalledWith(6);
  });
});
