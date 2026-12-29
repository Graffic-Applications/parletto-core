/**
 * On a phone a long press on a sidebar channel or DM opens a bottom sheet:
 * Mark as read, Star, Mute, Notifications and Leave channel (PCORE-787),
 * or Close conversation on a DM (PCORE-827).
 * A scroll or a moving finger is no long press, and a long press is no pull
 * to refresh.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    show: jest.fn(),
    star: jest.fn().mockResolvedValue({}),
    setNotificationLevel: jest.fn(),
    leave: jest.fn().mockResolvedValue({ success: true }),
    close: jest.fn().mockResolvedValue({ success: true, closed: true }),
    convertToChannel: jest.fn(),
    directMessages: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
    markAllRead: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: {
    list: jest.fn().mockResolvedValue({ threads: [], page: 1, has_more: false }),
    unread: jest.fn().mockResolvedValue({ unread_threads: 0 }),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/savedMessages", () => ({
  savedMessagesService: {
    list: jest.fn().mockResolvedValue({ success: true, saved_messages: [], message_ids: [] }),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

const mockOrganization = { id: 7, name: "Org" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockOrganization,
    organizations: [mockOrganization],
    switchOrganization: jest.fn(),
    loading: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({
    data: [
      { id: 11, name: "general", kind: "public_channel" },
      { id: 12, name: "random", kind: "public_channel" },
      { id: 13, name: "plans", kind: "private_channel" },
    ],
    isLoading: false,
  }),
  useDirectMessages: () => ({
    data: [{ id: 21, name: "Grace", kind: "direct_message", dm_user_ids: [2] }],
    isLoading: false,
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const showMock = channelsService.show as jest.Mock;
const setLevelMock = channelsService.setNotificationLevel as jest.Mock;

const membershipLevel = (notification_level: string) => ({
  channel: {
    id: 11,
    name: "general",
    kind: "public_channel",
    membership: { id: 1, muted: notification_level === "muted", notification_level },
  },
});

let pathname = "";
const LocationProbe = () => {
  pathname = useLocation().pathname;
  return null;
};

describe("Phone long-press sheet on a sidebar row", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  const perform = jest.fn();
  const originalMatchMedia = window.matchMedia;

  beforeEach(() => {
    jest.useFakeTimers();
    perform.mockReset();
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    showMock.mockReset().mockResolvedValue(membershipLevel("all"));
    setLevelMock
      .mockReset()
      .mockImplementation((_id: number, level: string) =>
        Promise.resolve({ success: true, notification_level: level, muted: level === "muted" })
      );
    (channelsService.star as jest.Mock).mockClear();
    (channelsService.leave as jest.Mock).mockClear();
    (channelsService.close as jest.Mock).mockClear();
    // A phone: every max-width query matches
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
      addListener: jest.fn(),
      removeListener: jest.fn(),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.matchMedia = originalMatchMedia;
    jest.useRealTimers();
  });

  const render = async (path = "/organizations/7/home") => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <NotificationsProvider>
            <MemoryRouter initialEntries={[path]}>
              <LocationProbe />
              <Routes>
                <Route
                  path="/organizations/:organizationId/*"
                  element={
                    <Layout>
                      <span>page</span>
                    </Layout>
                  }
                />
              </Routes>
            </MemoryRouter>
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
    act(() => notificationsCallbacks().connected());
  };

  const notificationsCallbacks = () =>
    create.mock.calls.find(([params]) => params.channel === "NotificationsChannel")[1];

  const receive = (data: Record<string, unknown>) => {
    act(() => notificationsCallbacks().received(data));
  };

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;

  const touch = (element: Element, type: string, point: { clientX: number; clientY: number }) => {
    let notPrevented = true;
    act(() => {
      notPrevented = element.dispatchEvent(
        Object.assign(new Event(type, { bubbles: true, cancelable: true }), {
          touches: type === "touchend" ? [] : [point],
          changedTouches: [point],
        })
      );
    });
    return notPrevented;
  };

  // Settles the sheet's query and React Query's batched updates
  const settle = async () => {
    await act(async () => {
      jest.advanceTimersByTime(20);
      await Promise.resolve();
    });
    await act(async () => {
      jest.advanceTimersByTime(20);
      await Promise.resolve();
    });
  };

  const longPress = async (name: string) => {
    const point = { clientX: 30, clientY: 100 };
    touch(row(name), "touchstart", point);
    act(() => jest.advanceTimersByTime(600));
    const notPrevented = touch(row(name), "touchend", point);
    await settle();
    return notPrevented;
  };

  const sheet = () => document.querySelector<HTMLElement>("[data-channel-actions]");
  const button = (label: string) =>
    Array.from(sheet()?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.trim() === label || b.textContent?.startsWith(label)
    );
  // A real tap: its touchstart ends the guard against the long press's click
  const tap = async (label: string) => {
    const target = button(label)!;
    touch(target, "touchstart", { clientX: 10, clientY: 700 });
    await act(async () => target.click());
  };
  const labels = () =>
    Array.from(sheet()?.querySelectorAll<HTMLButtonElement>("button") ?? []).map((b) =>
      b.getAttribute("aria-label") ?? b.textContent
    );

  it("opens a sheet with the channel's actions, not the channel or the small menu", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });

    const notPrevented = await longPress("general");

    // The compatibility click is cancelled, so the channel doesn't open
    expect(notPrevented).toBe(false);
    expect(pathname).toBe("/organizations/7/home");
    expect(document.querySelector("[data-sidebar-row-menu]")).toBeNull();
    expect(sheet()?.getAttribute("role")).toBe("dialog");
    expect(sheet()?.querySelector("h3")?.textContent).toBe("#general");
    expect(labels()).toEqual([
      "Close",
      "Mark as read",
      "Star",
      "Mute channel",
      "All messages",
      "Only mentions",
      "Nothing",
      "Move to section...",
      "Leave channel",
    ]);
    expect(showMock).toHaveBeenCalledWith(11);
    expect(button("All messages")?.getAttribute("aria-checked")).toBe("true");
    expect(button("Only mentions")?.getAttribute("aria-checked")).toBe("false");
  });

  it("Mark as read marks that channel and closes the sheet", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 3, 12: 0, 21: 0 }, organization_counts: { 7: 3 } });
    await longPress("general");

    await tap("Mark as read");

    expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 11 });
    await settle();
    act(() => jest.advanceTimersByTime(400));
    expect(sheet()).toBeNull();
  });

  it("Mark as read is only there with unread", async () => {
    await render();
    await longPress("random");
    expect(labels()).not.toContain("Mark as read");
  });

  it("Star stars it through the same service as the menu", async () => {
    await render();
    await longPress("random");
    await tap("Star");
    expect(channelsService.star).toHaveBeenCalledWith(12, true);
  });

  it("Mute and a notification level set the channel's level", async () => {
    await render();
    await longPress("general");
    await tap("Mute channel");
    expect(setLevelMock).toHaveBeenCalledWith(11, "muted");

    act(() => jest.advanceTimersByTime(400));
    await longPress("general");
    await tap("Only mentions");
    expect(setLevelMock).toHaveBeenLastCalledWith(11, "mentions");
  });

  it("while muted: Unmute sets All, and the levels can't be picked", async () => {
    showMock.mockResolvedValue(membershipLevel("muted"));
    await render();
    await longPress("general");

    expect(button("Only mentions")?.disabled).toBe(true);
    expect(sheet()?.textContent).toContain("Muted: only mentions notify you");
    await tap("Unmute channel");
    expect(setLevelMock).toHaveBeenCalledWith(11, "all");
  });

  it("Leave channel on a public channel leaves it at once, and goes home from it", async () => {
    await render("/organizations/7/channels/11");
    await longPress("general");
    await tap("Leave channel");
    await settle();

    expect(channelsService.leave).toHaveBeenCalledWith(11);
    expect(pathname).toBe("/organizations/7");
    // No "Leave #general?"
    expect(
      Array.from(document.querySelectorAll("[role='dialog']")).filter(
        (dialog) => !dialog.hasAttribute("data-channel-actions")
      )
    ).toHaveLength(0);
  });

  // PCORE-834: no way back in without an invite, so it asks first
  const leaveDialog = () =>
    Array.from(document.querySelectorAll<HTMLElement>("[role='dialog']")).find(
      (dialog) => !dialog.hasAttribute("data-channel-actions")
    );
  const dialogButton = (label: string) =>
    Array.from(leaveDialog()?.querySelectorAll<HTMLButtonElement>("button") ?? []).find(
      (b) => b.textContent?.trim() === label
    )!;

  it("Leave on a private channel closes the sheet and asks first; Cancel leaves nothing", async () => {
    await render("/organizations/7/channels/13");
    await longPress("plans");
    await tap("Leave channel");
    await settle();
    act(() => jest.advanceTimersByTime(400));

    expect(sheet()).toBeNull();
    expect(channelsService.leave).not.toHaveBeenCalled();
    expect(leaveDialog()?.textContent).toContain("Leave #plans?");
    expect(leaveDialog()?.textContent).toContain(
      "You won't be able to rejoin unless a member invites you."
    );
    expect(leaveDialog()?.textContent).toContain("Your messages will stay in the channel.");

    await act(async () => dialogButton("Cancel").click());
    await settle();
    expect(leaveDialog()).toBeUndefined();
    expect(channelsService.leave).not.toHaveBeenCalled();
    expect(pathname).toBe("/organizations/7/channels/13");
  });

  it("Leave channel in the private channel's dialog leaves it and goes home", async () => {
    await render("/organizations/7/channels/13");
    await longPress("plans");
    await tap("Leave channel");
    await settle();
    act(() => jest.advanceTimersByTime(400));

    await act(async () => dialogButton("Leave channel").click());
    await settle();

    expect(channelsService.leave).toHaveBeenCalledWith(13);
    expect(pathname).toBe("/organizations/7");
    expect(leaveDialog()).toBeUndefined();
  });

  it("a DM has Mute conversation and Close conversation, no Leave", async () => {
    await render();
    await longPress("Grace");
    expect(sheet()?.querySelector("h3")?.textContent).toBe("Grace");
    expect(labels()).toContain("Mute conversation");
    expect(labels()).not.toContain("Leave channel");
    expect(labels()[labels().length - 1]).toBe("Close conversation");
    // A 44px tap at least
    expect(button("Close conversation")?.className).toContain("min-h-12");
  });

  it("Close conversation closes the DM, and goes home from the DM it was in", async () => {
    await render("/organizations/7/channels/21");
    await longPress("Grace");
    await tap("Close conversation");
    await settle();

    expect(channelsService.close).toHaveBeenCalledWith(21);
    expect(pathname).toBe("/organizations/7");
  });

  it("Close conversation from elsewhere stays on the page", async () => {
    await render("/organizations/7/channels/11");
    await longPress("Grace");
    await tap("Close conversation");
    await settle();

    expect(channelsService.close).toHaveBeenCalledWith(21);
    expect(pathname).toBe("/organizations/7/channels/11");
  });

  it("a group DM that may be converted has Convert to a private channel, which asks for a name and opens the channel (PCORE-842)", async () => {
    (channelsService.convertToChannel as jest.Mock).mockResolvedValue({
      success: true,
      channel: { id: 21, name: "Ada, Grace, Bo", kind: "private_channel" },
    });
    showMock.mockResolvedValue({
      channel: {
        id: 21,
        kind: "direct_message",
        can_convert_to_channel: true,
        members: [{ id: 2, name: "Grace Hopper" }, { id: 3, name: "Bo" }],
        membership: { id: 1, muted: false, notification_level: "all" },
      },
    });
    await render("/organizations/7/channels/11");
    await longPress("Grace");
    expect(button("Convert to a private channel")?.className).toContain("min-h-12");

    await tap("Convert to a private channel");
    await settle();
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]:not([data-channel-actions])')!;
    const input = dialog.querySelector<HTMLInputElement>("#convert-channel-name")!;
    // The user first, then the others
    expect(input.value).toBe("Ada, Grace, Bo");

    const convert = Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Convert")!;
    await act(async () => convert.click());
    await settle();

    expect(channelsService.convertToChannel).toHaveBeenCalledWith(21, "Ada, Grace, Bo");
    expect(pathname).toBe("/organizations/7/channels/21");
  });

  it("a DM that can't be converted (a 1:1) has no Convert", async () => {
    await render();
    await longPress("Grace");
    expect(labels()).not.toContain("Convert to a private channel");
  });

  it("a scroll during the press cancels it", async () => {
    await render();
    const point = { clientX: 30, clientY: 100 };
    touch(row("general"), "touchstart", point);
    act(() => {
      container.querySelector("nav")!.dispatchEvent(new Event("scroll"));
    });
    act(() => jest.advanceTimersByTime(600));
    touch(row("general"), "touchend", point);
    await settle();

    expect(sheet()).toBeNull();
    expect(document.querySelector("[data-sidebar-row-menu]")).toBeNull();
  });

  it("a finger that moves is a scroll, not a press", async () => {
    await render();
    touch(row("general"), "touchstart", { clientX: 30, clientY: 100 });
    touch(row("general"), "touchmove", { clientX: 30, clientY: 60 });
    act(() => jest.advanceTimersByTime(600));
    await settle();

    expect(sheet()).toBeNull();
  });

  it("dragging down after the sheet opens doesn't pull to refresh", async () => {
    await render();
    const scroller = container.querySelector<HTMLElement>("[data-pull-to-refresh]")!;
    touch(row("general"), "touchstart", { clientX: 30, clientY: 100 });
    // Within the press's slop, but past the pull's
    touch(row("general"), "touchmove", { clientX: 30, clientY: 109 });
    act(() => jest.advanceTimersByTime(600));
    expect(sheet()).not.toBeNull();
    touch(row("general"), "touchmove", { clientX: 30, clientY: 300 });
    expect(scroller.getAttribute("data-pull-to-refresh")).toBe("idle");
    touch(row("general"), "touchend", { clientX: 30, clientY: 300 });
    expect(scroller.getAttribute("data-pull-to-refresh")).toBe("idle");
  });
});
