/**
 * The connection strip (PCORE-875): "Connecting…" while the cable is down,
 * "You're offline…" while the device has no network, nothing when live.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import {
  FIRST_CONNECT_GRACE_MS,
  useConnection,
} from "../../../app/javascript/react/contexts/ConnectionContext";
import {
  ConnectionAnnouncer,
  ConnectionBar,
} from "../../../app/javascript/react/components/layout/ConnectionBar";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";

let mockUser: { id: number } | null = null;
// Stable, or the provider would subscribe again on every render
const mockSetUser = jest.fn();

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, setUser: mockSetUser }),
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/utils/signedOut", () => ({
  confirmSignedOut: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const OFFLINE_TEXT = "You're offline. Messages will send when you reconnect.";

let status: string | undefined;
const StatusProbe = () => {
  status = useConnection();
  return null;
};

describe("ConnectionProvider and ConnectionBar", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onLine: boolean;
  const create = jest.fn();
  const queryClient = new QueryClient();
  let invalidate: jest.SpyInstance;

  const cable = () =>
    create.mock.calls[0][1] as {
      connected: () => void;
      disconnected: (detail?: { willAttemptReconnect?: boolean }) => void;
    };

  const render = () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <NotificationsProvider>
            <StatusProbe />
            <ConnectionBar />
            <ConnectionAnnouncer />
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
  };

  const goOffline = () => {
    onLine = false;
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
  };

  const goOnline = () => {
    onLine = true;
    act(() => {
      window.dispatchEvent(new Event("online"));
    });
  };

  const bar = () => container.querySelector("[data-connection-bar]");
  const announcement = () =>
    container.querySelector('[role="status"]')?.textContent;

  beforeEach(() => {
    jest.useFakeTimers();
    mockUser = { id: 1 };
    onLine = true;
    jest.spyOn(navigator, "onLine", "get").mockImplementation(() => onLine);
    create
      .mockReset()
      .mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    invalidate = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);
    jest.spyOn(console, "log").mockImplementation(() => {});
    status = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it("shows nothing while the page first connects within the grace", () => {
    render();
    act(() => {
      jest.advanceTimersByTime(FIRST_CONNECT_GRACE_MS - 100);
    });
    expect(status).toBe("online");
    expect(bar()).toBeNull();

    act(() => cable().connected());
    act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(status).toBe("online");
    expect(bar()).toBeNull();
    expect(announcement()).toBe("");
  });

  it("says Connecting… once the first connect takes longer than the grace", () => {
    render();
    act(() => {
      jest.advanceTimersByTime(FIRST_CONNECT_GRACE_MS);
    });
    expect(status).toBe("connecting");
    expect(bar()?.textContent).toBe("Connecting…");
    expect(bar()?.getAttribute("data-connection-bar")).toBe("connecting");
    expect(announcement()).toBe("Connecting…");

    act(() => cable().connected());
    expect(status).toBe("online");
    expect(bar()).toBeNull();
  });

  it("waits for nobody while signed out", () => {
    mockUser = null;
    render();
    act(() => {
      jest.advanceTimersByTime(FIRST_CONNECT_GRACE_MS * 3);
    });
    expect(status).toBe("online");
    expect(bar()).toBeNull();
  });

  it("says Connecting… at once after a drop, and goes on the reconnect", () => {
    render();
    act(() => cable().connected());
    act(() => cable().disconnected({ willAttemptReconnect: true }));
    expect(status).toBe("connecting");
    expect(bar()?.textContent).toBe("Connecting…");

    act(() => cable().connected());
    expect(status).toBe("online");
    expect(bar()).toBeNull();
  });

  it("says You're offline while the device has no network, and goes when it is back", () => {
    render();
    act(() => cable().connected());

    goOffline();
    expect(status).toBe("offline");
    expect(bar()?.textContent).toBe(OFFLINE_TEXT);
    expect(bar()?.getAttribute("aria-hidden")).toBe("true");
    expect(announcement()).toBe(OFFLINE_TEXT);

    // The socket notices later; offline still wins
    act(() => cable().disconnected({ willAttemptReconnect: true }));
    expect(status).toBe("offline");

    // Back online, the cable reopens: Connecting… until it has
    goOnline();
    expect(status).toBe("connecting");
    act(() => cable().connected());
    expect(status).toBe("online");
    expect(bar()).toBeNull();
  });

  it("starts offline when the device has no network", () => {
    onLine = false;
    render();
    expect(status).toBe("offline");
    expect(bar()?.textContent).toBe(OFFLINE_TEXT);
  });

  // The reconnect's own refetch covers it; the strip adds no second one
  it("refetches once when the connection comes back", () => {
    render();
    act(() => cable().connected());
    goOffline();
    act(() => cable().disconnected({ willAttemptReconnect: true }));
    goOnline();
    invalidate.mockClear();
    act(() => cable().connected());
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(invalidate).toHaveBeenCalledWith();
  });
});
