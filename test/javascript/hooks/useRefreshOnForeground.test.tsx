/**
 * PCORE-651: a list refetches when the user comes back to it (the tab
 * shown again, the window focused, the app back in the foreground, the
 * cable reconnected), at most once per 30 s.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  FOREGROUND_REFRESH_INTERVAL_MS,
  useRefreshOnForeground,
} from "../../../app/javascript/react/lib/hooks/useRefreshOnForeground";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockHandlers = new Set<(data: NotificationData) => void>();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => {
  const { useEffect, useRef } = jest.requireActual("react");
  return {
    useNotificationSubscription: (handler: (data: NotificationData) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const stable = (data: NotificationData) => ref.current(data);
        mockHandlers.add(stable);
        return () => mockHandlers.delete(stable);
      }, []);
    },
  };
});

type Callback = (data: unknown) => void;

function Refresher({ refresh, enabled }: { refresh: () => void; enabled?: boolean }) {
  useRefreshOnForeground(refresh, { enabled });
  return null;
}

describe("useRefreshOnForeground", () => {
  let container: HTMLDivElement;
  let root: Root;
  let now: number;
  let refresh: jest.Mock;
  let nativeListeners: { plugin: string; event: string; callback: Callback; removed: boolean }[];

  const render = (props: { enabled?: boolean } = {}) =>
    act(() => root.render(<Refresher refresh={refresh} {...props} />));
  const later = (ms = FOREGROUND_REFRESH_INTERVAL_MS) => {
    now += ms;
  };
  const show = () =>
    act(() => {
      (document as unknown as { visibilityState: string }).visibilityState = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const hide = () =>
    act(() => {
      (document as unknown as { visibilityState: string }).visibilityState = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    });
  const focus = () => act(() => window.dispatchEvent(new Event("focus")));
  const cable = (type: string) =>
    act(() => mockHandlers.forEach((handler) => handler({ type })));
  const installShell = (plugins: string[]) => {
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      PluginHeaders: plugins.map((name) => ({ name })),
      addListener: (plugin: string, event: string, callback: Callback) => {
        const listener = { plugin, event, callback, removed: false };
        nativeListeners.push(listener);
        return { remove: () => { listener.removed = true; } };
      },
    };
  };

  beforeEach(() => {
    now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    refresh = jest.fn();
    nativeListeners = [];
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    (document as unknown as { visibilityState: string }).visibilityState = "visible";
    jest.restoreAllMocks();
  });

  it("refreshes when the tab is shown again, not when it is hidden", () => {
    render();
    later();
    hide();
    expect(refresh).not.toHaveBeenCalled();
    show();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes when the window gets focus", () => {
    render();
    later();
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("refreshes when the cable reconnects, not on its first connect", () => {
    render();
    later();
    cable("connected");
    expect(refresh).not.toHaveBeenCalled();
    cable("reconnected");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("runs at most once per interval, counted from when it was enabled", () => {
    render();
    // The caller fetched just now
    show();
    focus();
    expect(refresh).not.toHaveBeenCalled();

    later();
    show();
    focus();
    cable("reconnected");
    expect(refresh).toHaveBeenCalledTimes(1);

    later(FOREGROUND_REFRESH_INTERVAL_MS - 1);
    focus();
    expect(refresh).toHaveBeenCalledTimes(1);
    later(1);
    focus();
    expect(refresh).toHaveBeenCalledTimes(2);
  });

  it("calls the latest callback", () => {
    render();
    const newer = jest.fn();
    act(() => root.render(<Refresher refresh={newer} />));
    later();
    focus();
    expect(refresh).not.toHaveBeenCalled();
    expect(newer).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled, and stops listening when unmounted", () => {
    render({ enabled: false });
    later();
    show();
    focus();
    cable("reconnected");
    expect(refresh).not.toHaveBeenCalled();

    render({ enabled: true });
    act(() => root.unmount());
    root = createRoot(container);
    later();
    show();
    focus();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("refreshes when the iOS or Android app comes back to the foreground", () => {
    installShell(["App", "PushNotifications"]);
    render();
    const listener = nativeListeners.find(
      (l) => l.plugin === "App" && l.event === "appStateChange"
    )!;
    expect(listener).toBeDefined();

    later();
    act(() => listener.callback({ isActive: false }));
    expect(refresh).not.toHaveBeenCalled();
    act(() => listener.callback({ isActive: true }));
    expect(refresh).toHaveBeenCalledTimes(1);

    act(() => root.unmount());
    root = createRoot(container);
    expect(listener.removed).toBe(true);
  });

  it("doesn't listen to a shell without the App plugin", () => {
    installShell(["PushNotifications"]);
    render();
    expect(nativeListeners).toEqual([]);
  });
});
