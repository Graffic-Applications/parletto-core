/**
 * PCORE-655: the sidebar's channels and DMs and the inbox are kept current
 * by pushes, which a phone that was asleep missed. They now refetch when
 * the user comes back, on the same trigger as the lists of people: one
 * request each per return, none on the first connect, and none twice when
 * a reconnect has already refetched everything.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { ForegroundRefresher } from "../../../app/javascript/react/components/layout/ForegroundRefresher";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { FOREGROUND_REFRESH_INTERVAL_MS } from "../../../app/javascript/react/lib/hooks/useRefreshOnForeground";
import { INBOX_QUERY_KEY } from "../../../app/javascript/react/lib/hooks/useInbox";

// Stable, as the real ones are: a new setUser would subscribe again
const mockAuth = { user: { id: 1 }, setUser: jest.fn() };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => mockAuth,
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { markUnread: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const KEYS = {
  channels: ["channels", 3],
  directMessages: ["directMessages", 3],
  inbox: INBOX_QUERY_KEY,
} as const;

type Name = keyof typeof KEYS;

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("ForegroundRefresher and the sidebar lists", () => {
  let container: HTMLDivElement;
  let root: Root;
  let now: number;
  let fetches: Record<Name, number>;
  let cable: { connected: () => void; disconnected: () => void };
  const create = jest.fn();

  function List({ name }: { name: Name }) {
    useQuery({
      queryKey: KEYS[name],
      queryFn: async () => {
        fetches[name] += 1;
        await wait(5);
        return [];
      },
    });
    return null;
  }

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    fetches = { channels: 0, directMessages: 0, inbox: 0 };
    create.mockReset().mockImplementation((_params, callbacks) => {
      cable = callbacks;
      return { unsubscribe: jest.fn(), perform: jest.fn() };
    });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <NotificationsProvider>
            <ForegroundRefresher />
            <List name="channels" />
            <List name="directMessages" />
            <List name="inbox" />
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
    await act(() => wait(20));
    expect(create).toHaveBeenCalledTimes(1);
  };

  const settle = () => act(() => wait(20));
  const expectFetches = (count: number) =>
    expect(fetches).toEqual({ channels: count, directMessages: count, inbox: count });

  it("does not refetch on the first connect", async () => {
    await render();
    expectFetches(1);

    now += FOREGROUND_REFRESH_INTERVAL_MS;
    act(() => cable.connected());
    await settle();

    expectFetches(1);
  });

  it("refetches each list once when the user comes back", async () => {
    await render();
    act(() => cable.connected());
    await settle();

    now += FOREGROUND_REFRESH_INTERVAL_MS;
    act(() => {
      // An unlock focuses the window and shows the tab at once
      (document as unknown as { visibilityState: string }).visibilityState = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new Event("focus"));
    });
    await settle();
    expectFetches(2);

    // Within 30 s, coming back again asks for nothing more
    now += 1_000;
    act(() => window.dispatchEvent(new Event("focus")));
    await settle();
    expectFetches(2);
  });

  it("refetches each list once after a reconnect, not twice", async () => {
    await render();
    act(() => cable.connected());
    await settle();

    now += FOREGROUND_REFRESH_INTERVAL_MS;
    act(() => cable.disconnected());
    act(() => cable.connected());
    await settle();

    expectFetches(2);
  });
});
