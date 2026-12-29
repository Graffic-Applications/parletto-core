/**
 * Tests for the NotificationsChannel subscription lifecycle (the
 * cable connection opened before sign-in was rejected and never reconnected,
 * so messages did not appear live until a reload).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  NotificationData,
  NotificationsProvider,
  useNotifications,
  useNotificationSubscription,
} from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer, disconnectConsumer } from "../../../app/javascript/react/lib/actioncable";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { loadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";
import { clearUserDrafts } from "../../../app/javascript/react/lib/utils/drafts";

let mockUser: { id: number } | null = null;
const mockSetUser = jest.fn();

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser, setUser: mockSetUser }),
}));

const create = jest.fn();
const unsubscribe = jest.fn();

jest.mock("../../../app/javascript/react/lib/actioncable", () => ({
  getConsumer: jest.fn(),
  disconnectConsumer: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { markUnread: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/lib/utils/drafts", () => ({
  clearUserDrafts: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("NotificationsProvider", () => {
  let container: HTMLDivElement;
  let root: Root;
  const queryClient = new QueryClient();

  const render = () => {
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <NotificationsProvider>
            <div />
          </NotificationsProvider>
        </QueryClientProvider>
      );
    });
  };

  beforeEach(() => {
    mockUser = null;
    create.mockReset().mockReturnValue({ unsubscribe, perform: jest.fn() });
    unsubscribe.mockReset();
    (getConsumer as jest.Mock).mockReset().mockReturnValue({ subscriptions: { create } });
    (disconnectConsumer as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // A pause set in another tab or on another device
  it("applies a notifications_paused broadcast to the signed-in user", () => {
    mockUser = { id: 1 };
    render();
    const handlers = create.mock.calls[0][1] as {
      received: (data: unknown) => void;
    };
    mockSetUser.mockReset();

    act(() => {
      handlers.received({
        type: "notifications_paused",
        paused_until: "2026-10-28T16:00:00Z",
        paused_by_schedule: true,
        schedule_closes_at: null,
      });
    });

    const update = mockSetUser.mock.calls[0][0];
    expect(update({ id: 1, name: "Me" })).toEqual({
      id: 1,
      name: "Me",
      notifications_paused_until: "2026-10-28T16:00:00Z",
      notifications_paused_by_schedule: true,
      notification_schedule_closes_at: null,
    });

    act(() => {
      handlers.received({
        type: "notifications_paused",
        paused_until: null,
        paused_by_schedule: false,
        schedule_closes_at: "2026-10-28T17:00:00Z",
      });
    });
    expect(mockSetUser.mock.calls[1][0]({ id: 1 })).toEqual({
      id: 1,
      notifications_paused_until: null,
      notifications_paused_by_schedule: false,
      notification_schedule_closes_at: "2026-10-28T17:00:00Z",
    });
  });

  it("does not open a cable connection while signed out", () => {
    render();

    expect(getConsumer).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it("subscribes once the user signs in", () => {
    render();
    mockUser = { id: 1 };
    render();

    expect(create).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledWith(
      { channel: "NotificationsChannel" },
      expect.any(Object)
    );
  });

  it("drops the consumer and resubscribes when the user changes", () => {
    mockUser = { id: 1 };
    render();
    mockUser = { id: 2 };
    render();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnectConsumer).toHaveBeenCalledTimes(1);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("drops the consumer on sign-out", () => {
    mockUser = { id: 1 };
    render();
    mockUser = null;
    render();

    expect(unsubscribe).toHaveBeenCalledTimes(1);
    expect(disconnectConsumer).toHaveBeenCalledTimes(1);
  });

  // Signed out on another device, the server closes the cable
  // with reconnect: false
  describe("disconnected", () => {
    const fetchMock = jest.fn();

    const disconnect = async (detail?: { willAttemptReconnect: boolean }) => {
      const { disconnected } = create.mock.calls[0][1];
      await act(async () => {
        disconnected(detail);
        // Let the users/current check settle
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    };

    beforeEach(() => {
      fetchMock.mockReset();
      (loadPage as jest.Mock).mockReset();
      (clearUserDrafts as jest.Mock).mockReset();
      global.fetch = fetchMock as unknown as typeof fetch;
      mockUser = { id: 1 };
      render();
    });

    it("sends a signed-out device to the sign-in page with the notice", async () => {
      fetchMock.mockResolvedValue({ status: 401 });

      await disconnect({ willAttemptReconnect: false });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe("/api/v1/users/current");
      expect(clearUserDrafts).toHaveBeenCalledWith(1);
      expect(loadPage).toHaveBeenCalledWith("/login?signed_out=1");
    });

    it("stays put when the user is still signed in", async () => {
      fetchMock.mockResolvedValue({ status: 200 });

      await disconnect({ willAttemptReconnect: false });

      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(loadPage).not.toHaveBeenCalled();
    });

    it("does not check on an ordinary drop that will reconnect", async () => {
      await disconnect({ willAttemptReconnect: true });
      await disconnect();

      expect(fetchMock).not.toHaveBeenCalled();
      expect(loadPage).not.toHaveBeenCalled();
    });
  });

  describe("new_channel", () => {
    const receive = (data: Record<string, unknown>) => {
      const { received } = create.mock.calls[0][1];
      act(() => received(data));
    };

    it("refreshes the DM list for every organization", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      mockUser = { id: 1 };
      render();

      receive({ type: "new_channel", channel_id: 5, channel_kind: "dm", organization_id: 1 });

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["directMessages"] });
      invalidate.mockRestore();
    });

    it("refreshes the channel list for a public or private channel", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      mockUser = { id: 1 };
      render();

      receive({ type: "new_channel", channel_id: 6, channel_kind: "private_channel", organization_id: 1 });

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["channels"] });
      invalidate.mockRestore();
    });

    it("channel_converted: the sidebar moves it from DMs to Channels and an open copy refetches (PCORE-842)", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      mockUser = { id: 1 };
      render();

      receive({ type: "channel_converted", channel_id: 9, channel_name: "launch", channel_kind: "private_channel", organization_id: 1 });

      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["channels"] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["directMessages"] });
      expect(invalidate).toHaveBeenCalledWith({ queryKey: ["channel", 9] });
      invalidate.mockRestore();
    });

    it("matches the sidebar's organization-scoped query keys", async () => {
      const client = new QueryClient();
      const fetchDMs = jest.fn().mockResolvedValue([]);
      await client.prefetchQuery({ queryKey: ["directMessages", 1], queryFn: fetchDMs });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={client}>
            <NotificationsProvider>
              <div />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });

      receive({ type: "new_channel", channel_id: 5, channel_kind: "dm", organization_id: 1 });

      expect(client.getQueryState(["directMessages", 1])?.isInvalidated).toBe(true);
    });
  });

  describe("channel_updated", () => {
    it("refreshes the sidebar and renames an open channel header in place", () => {
      const client = new QueryClient();
      client.setQueryData(["channels", 1], { channels: [] });
      client.setQueryData(["channel", 7], {
        channel: { id: 7, name: "old-name" },
        messages: [{ id: 1 }],
      });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={client}>
            <NotificationsProvider>
              <div />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });

      const { received } = create.mock.calls[0][1];
      act(() =>
        received({
          type: "channel_updated",
          channel_id: 7,
          channel_name: "new-name",
          channel_kind: "public_channel",
          organization_id: 1,
        })
      );

      expect(client.getQueryState(["channels", 1])?.isInvalidated).toBe(true);
      expect(client.getQueryData(["channel", 7])).toEqual({
        channel: { id: 7, name: "new-name" },
        messages: [{ id: 1 }],
      });
    });

    it("made private: the open channel gets its lock and search refetches (PCORE-828)", () => {
      const client = new QueryClient();
      client.setQueryData(["channel", 7], {
        channel: { id: 7, name: "design", kind: "public_channel", can_make_private: true },
        messages: [{ id: 1 }],
      });
      client.setQueryData(["messageSearch", 1, "plans"], { pages: [] });
      client.setQueryData(["topSearchPlaces", 1, "des"], { channels: [] });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={client}>
            <NotificationsProvider>
              <div />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });

      const { received } = create.mock.calls[0][1];
      act(() =>
        received({
          type: "channel_updated",
          channel_id: 7,
          channel_name: "design",
          channel_kind: "private_channel",
          organization_id: 1,
        })
      );

      expect(client.getQueryData(["channel", 7])).toEqual({
        channel: { id: 7, name: "design", kind: "private_channel", can_make_private: false },
        messages: [{ id: 1 }],
      });
      expect(client.getQueryState(["messageSearch", 1, "plans"])?.isInvalidated).toBe(true);
      expect(client.getQueryState(["topSearchPlaces", 1, "des"])?.isInvalidated).toBe(true);
    });

    it("patches a new or cleared topic into an open channel header", () => {
      const client = new QueryClient();
      client.setQueryData(["channel", 7], {
        channel: { id: 7, name: "planning", description: "Old topic" },
        messages: [{ id: 1 }],
      });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={client}>
            <NotificationsProvider>
              <div />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });

      const { received } = create.mock.calls[0][1];
      const update = (channel_description: string | null) =>
        act(() =>
          received({
            type: "channel_updated",
            channel_id: 7,
            channel_name: "planning",
            channel_description,
            channel_kind: "public_channel",
            organization_id: 1,
          })
        );

      update("Shipping the next release");
      expect(client.getQueryData(["channel", 7])).toEqual({
        channel: { id: 7, name: "planning", description: "Shipping the next release" },
        messages: [{ id: 1 }],
      });

      update(null);
      expect(client.getQueryData(["channel", 7])).toEqual({
        channel: { id: 7, name: "planning", description: null },
        messages: [{ id: 1 }],
      });
    });
  });

  describe("markAsRead", () => {
    let markAsRead: (channelId: number) => void;
    const Grab = () => {
      markAsRead = useNotifications().markAsRead;
      return null;
    };
    const perform = jest.fn();

    beforeEach(() => {
      perform.mockReset();
      create.mockReturnValue({ unsubscribe, perform });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <NotificationsProvider>
              <Grab />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });
    });

    it("holds a mark-read sent before the subscription is confirmed until it is", () => {
      markAsRead(7);
      expect(perform).not.toHaveBeenCalled();

      act(() => create.mock.calls[0][1].connected());

      expect(perform).toHaveBeenCalledTimes(1);
      expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 7 });
    });

    it("sends straight away once connected, and holds it again after a disconnect", () => {
      const { connected, disconnected } = create.mock.calls[0][1];
      act(() => connected());
      markAsRead(7);
      expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 7 });

      act(() => disconnected());
      markAsRead(8);
      expect(perform).toHaveBeenCalledTimes(1);
      act(() => connected());
      expect(perform).toHaveBeenLastCalledWith("mark_as_read", { channel_id: 8 });
    });
  });

  describe("markUnread", () => {
    let notifications: ReturnType<typeof useNotifications>;
    const Grab = () => {
      notifications = useNotifications();
      return null;
    };
    const perform = jest.fn();
    const markUnread = messagesService.markUnread as jest.Mock;

    beforeEach(() => {
      perform.mockReset();
      markUnread.mockReset().mockResolvedValue({ success: true });
      create.mockReturnValue({ unsubscribe, perform });
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <NotificationsProvider>
              <Grab />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });
    });

    it("drops a read still queued for the channel, so the cable connecting doesn't undo it", async () => {
      notifications.markAsRead(7);
      await act(() => notifications.markUnread(7, 42));
      expect(markUnread).toHaveBeenCalledWith(7, 42);

      act(() => create.mock.calls[0][1].connected());

      expect(perform).not.toHaveBeenCalled();
    });

    it("holds automatic reads of that channel until the hold is released", async () => {
      act(() => create.mock.calls[0][1].connected());
      await act(() => notifications.markUnread(7, 42));

      notifications.markAsRead(7);
      notifications.markAsRead(8);
      expect(perform).toHaveBeenCalledTimes(1);
      expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 8 });

      notifications.releaseUnreadHold(7);
      notifications.markAsRead(7);
      expect(perform).toHaveBeenLastCalledWith("mark_as_read", { channel_id: 7 });
    });

    it("marking the organization read ends the hold", async () => {
      act(() => create.mock.calls[0][1].connected());
      await act(() => notifications.markUnread(7, 42));

      act(() => notifications.markOrganizationRead(3, [7]));
      notifications.markAsRead(7);

      expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 7 });
    });

    it("doesn't hold reads when the request fails", async () => {
      act(() => create.mock.calls[0][1].connected());
      markUnread.mockRejectedValue(new Error("nope"));
      await act(() => expect(notifications.markUnread(7, 42)).rejects.toThrow("nope"));

      notifications.markAsRead(7);
      expect(perform).toHaveBeenCalledWith("mark_as_read", { channel_id: 7 });
    });
  });

  // Back from the background or a network drop: what was broadcast
  // meanwhile was missed
  describe("reconnected", () => {
    const received: NotificationData[] = [];
    const Probe = () => {
      useNotificationSubscription((data) => received.push(data));
      return null;
    };

    beforeEach(() => {
      received.length = 0;
      mockUser = { id: 1 };
      act(() => {
        root.render(
          <QueryClientProvider client={queryClient}>
            <NotificationsProvider>
              <Probe />
            </NotificationsProvider>
          </QueryClientProvider>
        );
      });
    });

    it("refetches the queries and tells subscribers on a second connect only", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      const { connected, disconnected } = create.mock.calls[0][1];

      // The first only says the subscription is live
      act(() => connected());
      expect(invalidate).not.toHaveBeenCalled();
      expect(received).toEqual([{ type: "connected" }]);

      act(() => disconnected({ willAttemptReconnect: true }));
      act(() => connected());
      expect(invalidate).toHaveBeenCalledWith();
      expect(received).toEqual([{ type: "connected" }, { type: "reconnected" }]);
      invalidate.mockRestore();
    });

    // OrganizationContext refetches the switcher on it (PCORE-651)
    it("passes organizations_changed on to subscribers", () => {
      const { received: receive } = create.mock.calls[0][1];
      act(() => receive({ type: "organizations_changed", organization_id: 4 }));
      expect(received).toEqual([{ type: "organizations_changed", organization_id: 4 }]);
    });

    // A bot's buttons follow it (MessageButtons, PCORE-661)
    it("passes button_update on to subscribers", () => {
      const { received: receive } = create.mock.calls[0][1];
      const data = { type: "button_update", channel_id: 5, message_id: 9, buttons: [], button_choices: [] };
      act(() => receive(data));
      expect(received).toEqual([data]);
    });

    // An open document refetches its comments, and the people a comment is
    // for get a toast or notification (PCORE-850)
    it.each([
      { type: "document_comment", channel_id: 5, document_id: 3, thread_id: 8, kind: "replied" },
      { type: "document_comment_notification", channel_id: 5, document_id: 3, thread_id: 8 },
    ])("passes $type on to subscribers", (data) => {
      const { received: receive } = create.mock.calls[0][1];
      act(() => receive(data));
      expect(received).toEqual([data]);
    });

    // The "@" suggestions and Members lists refetch (PCORE-652), and the
    // "/" list, as a bot may have joined or left (PCORE-660)
    it("refetches the channel's member lists on channel_members_changed", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      const { received: receive } = create.mock.calls[0][1];
      const data = { type: "channel_members_changed", channel_id: 5, organization_id: 4 };
      act(() => receive(data));
      expect(invalidate.mock.calls).toEqual([
        [{ queryKey: ["channelMembers", 5] }],
        [{ queryKey: ["channelCommands", 5] }],
      ]);
      expect(received).toEqual([data]);
      invalidate.mockRestore();
    });

    // A bot changed its slash commands: the composer's "/" list refetches
    it("refetches the channel's commands on bot_commands_changed", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      const { received: receive } = create.mock.calls[0][1];
      const data = { type: "bot_commands_changed", channel_id: 5, organization_id: 4 };
      act(() => receive(data));
      expect(invalidate.mock.calls).toEqual([[{ queryKey: ["channelCommands", 5] }]]);
      expect(received).toEqual([data]);
      invalidate.mockRestore();
    });

    it("refetches every member list and the groups on organization_members_changed", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      const { received: receive } = create.mock.calls[0][1];
      act(() => receive({ type: "organization_members_changed", organization_id: 4 }));
      expect(invalidate.mock.calls).toEqual([
        [{ queryKey: ["channelMembers"] }],
        [{ queryKey: ["mentionMembers"] }],
        [{ queryKey: ["userGroups"] }],
      ]);
      expect(received).toEqual([{ type: "organization_members_changed", organization_id: 4 }]);
      invalidate.mockRestore();
    });

    it("refetches the groups on user_groups_changed", () => {
      const invalidate = jest.spyOn(queryClient, "invalidateQueries");
      const { received: receive } = create.mock.calls[0][1];
      act(() => receive({ type: "user_groups_changed", organization_id: 4 }));
      expect(invalidate.mock.calls).toEqual([[{ queryKey: ["userGroups"] }]]);
      expect(received).toEqual([{ type: "user_groups_changed", organization_id: 4 }]);
      invalidate.mockRestore();
    });
  });
});
