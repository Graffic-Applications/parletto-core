/**
 * Opening a channel shows its header and composer at once from the
 * sidebar's entry, and only the messages wait for the channel and its
 * history (PCORE-732). A channel the sidebar doesn't list waits as before.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelShowPage } from "../../../app/javascript/react/components/pages/ChannelShowPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Channel, Message } from "../../../app/javascript/react/types";

const mockMarkAsRead = jest.fn();
let mockChannels: Channel[] = [];
let mockDirectMessages: Channel[] = [];
let mockComposerMounts = 0;

jest.mock("sonner", () => ({
  toast: { error: jest.fn(), success: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { show: jest.fn(), visit: jest.fn() },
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
  useNotifications: () => ({
    markAsRead: mockMarkAsRead,
    releaseUnreadHold: () => {},
  }),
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
    useChannels: () => ({ data: mockChannels }),
    useDirectMessages: () => ({ data: mockDirectMessages }),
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
  Header: ({ channel }: { channel: Channel }) => (
    <h1 data-testid="header">
      {channel.kind === "direct_message"
        ? channel.members?.map((m) => m.name).join(", ")
        : channel.name}
    </h1>
  ),
}));
jest.mock("../../../app/javascript/react/components/layout/ChannelBookmarksBar", () => ({
  ChannelBookmarksBar: () => null,
  channelBookmarksQueryKey: (id: number) => ["channelBookmarks", id],
}));
// Counts its mounts, to show it isn't replaced once the channel loads
jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => {
  const { useEffect } = jest.requireActual("react");
  return {
    MessageForm: ({ ariaLabel }: { ariaLabel: string }) => {
      useEffect(() => {
        mockComposerMounts += 1;
      }, []);
      return <div data-testid="message-form" aria-label={ariaLabel} />;
    },
  };
});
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
const visit = channelsService.visit as jest.Mock;
const index = messagesService.index as jest.Mock;

const listed: Channel = {
  id: 6,
  name: "launch",
  kind: "public_channel",
  organization_id: 1,
  archived: false,
  deleted: false,
  created_at: "2026-12-01T00:00:00Z",
  updated_at: "2026-12-01T00:00:00Z",
};
const loaded = {
  ...listed,
  is_member: true,
  membership: { muted: false, last_read_at: null },
};

// A request that answers when the test says so
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

describe("ChannelShowPage while the channel loads", () => {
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

  const header = () => container.querySelector('[data-testid="header"]');
  const composer = () =>
    container.querySelector('[data-testid="message-form"]');
  const message = () => container.querySelector('[data-message-id="13"]');
  const text = () => container.textContent ?? "";

  beforeEach(() => {
    // A channel an earlier test loaded would draw from the cache (PCORE-879)
    window.localStorage.clear();
    mockChannels = [listed];
    mockDirectMessages = [];
    mockComposerMounts = 0;
    mockMarkAsRead.mockReset();
    show.mockReset();
    visit.mockReset().mockResolvedValue(undefined);
    index.mockReset().mockResolvedValue({
      success: true,
      messages: [{ id: 13, channel_id: 6 }],
      has_more: false,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows the header and the composer at once, and loading only in the messages", async () => {
    const channelRequest = deferred<unknown>();
    show.mockReturnValue(channelRequest.promise);
    renderPage();
    await flush();

    expect(header()?.textContent).toBe("launch");
    expect(composer()?.getAttribute("aria-label")).toBe("Message #launch");
    expect(text()).toContain("Loading messages...");
    expect(text()).not.toContain("Loading channel...");
    // The history is requested alongside the channel, not after it
    expect(index).toHaveBeenCalledWith(6, undefined);
    // The messages arrived, but they wait for the read state, so the list
    // opens at its place (the "New messages" divider or the bottom)
    expect(message()).toBeNull();
    // Not marked read, or remembered, from the sidebar's entry
    expect(mockMarkAsRead).not.toHaveBeenCalled();
    expect(visit).not.toHaveBeenCalled();

    channelRequest.resolve({ channel: loaded, messages: [] });
    await flush();
    await flush();

    expect(message()).not.toBeNull();
    expect(text()).not.toContain("Loading messages...");
    expect(mockMarkAsRead).toHaveBeenCalledWith(6);
    expect(visit).toHaveBeenCalledWith(6);
    // The same composer all along: nothing typed into it is lost
    expect(composer()).not.toBeNull();
    expect(mockComposerMounts).toBe(1);
  });

  it("keeps the messages loading until they arrive, once the channel has", async () => {
    const messagesRequest = deferred<unknown>();
    index.mockReturnValue(messagesRequest.promise);
    show.mockResolvedValue({ channel: loaded, messages: [] });
    renderPage();
    await flush();
    await flush();

    expect(header()?.textContent).toBe("launch");
    expect(composer()).not.toBeNull();
    expect(text()).toContain("Loading messages...");

    messagesRequest.resolve({
      success: true,
      messages: [{ id: 13, channel_id: 6 }],
      has_more: false,
    });
    await flush();

    expect(message()).not.toBeNull();
    expect(mockComposerMounts).toBe(1);
  });

  it("shows a DM from its sidebar entry, and Parletto's DM without a composer", async () => {
    mockChannels = [];
    mockDirectMessages = [
      {
        ...listed,
        name: "Parletto",
        kind: "direct_message",
        system_dm: true,
        members: [{ id: 9, name: "Parletto" }],
      },
    ];
    show.mockReturnValue(new Promise(() => {}));
    renderPage();
    await flush();

    expect(header()?.textContent).toBe("Parletto");
    expect(composer()).toBeNull();
    expect(text()).toContain("Parletto sends tips here. It can't read replies.");
    expect(text()).toContain("Loading messages...");
  });

  it("waits for a channel the sidebar doesn't list", async () => {
    mockChannels = [];
    show.mockReturnValue(new Promise(() => {}));
    renderPage();
    await flush();

    expect(text()).toContain("Loading channel...");
    expect(header()).toBeNull();
    expect(composer()).toBeNull();
  });

  it("waits for a listed channel of another organization", async () => {
    mockChannels = [{ ...listed, organization_id: 2 }];
    show.mockReturnValue(new Promise(() => {}));
    renderPage();
    await flush();

    expect(text()).toContain("Loading channel...");
    expect(composer()).toBeNull();
  });
});
