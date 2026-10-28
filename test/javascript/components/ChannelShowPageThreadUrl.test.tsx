/**
 * Tests for opening the thread panel from a thread URL (PCORE-46: a hard
 * reload on /channels/:id/threads/:rootId left the panel closed because the
 * page tried to open the thread before the message list had mounted).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  MemoryRouter,
  NavigateFunction,
  Route,
  Routes,
  useNavigate,
} from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelShowPage } from "../../../app/javascript/react/components/pages/ChannelShowPage";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { show: jest.fn() },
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
    useBrowserNotifications: () => ({ handleBrowserNotification: () => {} }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: () => {} }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

// Stand-ins for the parts of the page this test doesn't exercise
jest.mock("../../../app/javascript/react/components/layout/Header", () => ({
  Header: () => null,
}));
jest.mock("../../../app/javascript/react/components/messages/MessageForm", () => ({
  MessageForm: () => null,
}));
jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));
jest.mock(
  "../../../app/javascript/react/components/messages/ThreadPanel/ThreadPanel",
  () => ({
    ThreadPanel: ({ rootMessage }: { rootMessage: Message }) => (
      <div data-testid="thread-panel" data-root-id={rootMessage.id} />
    ),
  })
);

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const show = channelsService.show as jest.Mock;
const index = messagesService.index as jest.Mock;
const thread = messagesService.thread as jest.Mock;

const channel = {
  id: 1,
  name: "General",
  organization_id: 1,
  archived: false,
  membership: { muted: false },
};

// The loaded page only holds the latest messages; root 1 is older than it
const loadedPage = [83, 84, 85].map((id) => ({ id }) as Message);

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
};

const threadResponse = (rootId: number) => ({
  success: true,
  root_message: { id: rootId } as Message,
  replies: [],
});

// Let the channel query, asset cookie and thread fetch settle (react-query
// batches its updates on a timeout, so wait a macrotask too)
const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const panel = () =>
  document.querySelector<HTMLElement>('[data-testid="thread-panel"]');

describe("ChannelShowPage thread URL", () => {
  let container: HTMLDivElement;
  let root: Root;
  let navigate: NavigateFunction;

  const CaptureNavigate = () => {
    navigate = useNavigate();
    return null;
  };

  const renderAt = (path: string) => {
    act(() => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <CaptureNavigate />
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id/threads/:rootId"
                element={<ChannelShowPage />}
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  beforeEach(() => {
    show.mockReset();
    index.mockReset().mockResolvedValue({
      success: true,
      messages: loadedPage,
      has_more: true,
      oldest_id: 83,
    });
    thread.mockReset().mockImplementation((_channelId: number, id: number) =>
      Promise.resolve(threadResponse(id))
    );
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("opens the thread on a hard reload, once the channel has loaded", async () => {
    const channelLoad = deferred<{ success: boolean; channel: typeof channel }>();
    show.mockReturnValue(channelLoad.promise);

    renderAt("/organizations/1/channels/1/threads/85");
    await flush();
    // Still loading the channel: the message list isn't mounted yet
    expect(panel()).toBeNull();

    await act(async () => {
      channelLoad.resolve({ success: true, channel });
    });
    await flush();

    expect(thread).toHaveBeenCalledWith(1, 85);
    expect(panel()?.dataset.rootId).toBe("85");
  });

  it("opens a thread whose root is older than the loaded page", async () => {
    show.mockResolvedValue({ success: true, channel });

    renderAt("/organizations/1/channels/1/threads/1");
    await flush();
    await flush();

    expect(thread).toHaveBeenCalledWith(1, 1);
    expect(panel()?.dataset.rootId).toBe("1");
  });

  it("switches the panel when navigating to another thread", async () => {
    show.mockResolvedValue({ success: true, channel });

    renderAt("/organizations/1/channels/1/threads/85");
    await flush();
    await flush();
    expect(panel()?.dataset.rootId).toBe("85");

    act(() => {
      navigate("/organizations/1/channels/1/threads/83");
    });
    await flush();

    expect(panel()?.dataset.rootId).toBe("83");
  });

  it("keeps the latest thread when an earlier one responds late", async () => {
    show.mockResolvedValue({ success: true, channel });
    const slow = deferred<ReturnType<typeof threadResponse>>();
    thread.mockImplementation((_channelId: number, id: number) =>
      id === 85 ? slow.promise : Promise.resolve(threadResponse(id))
    );

    renderAt("/organizations/1/channels/1/threads/85");
    await flush();
    act(() => {
      navigate("/organizations/1/channels/1/threads/83");
    });
    await flush();
    expect(panel()?.dataset.rootId).toBe("83");

    await act(async () => {
      slow.resolve(threadResponse(85));
    });
    await flush();

    expect(panel()?.dataset.rootId).toBe("83");
  });
});
