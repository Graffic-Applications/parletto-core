/**
 * Pin and unpin from the message menu (desktop and mobile), and the
 * channel header's Pinned list, which opens a message with its ?message= link.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ChannelPinsProvider,
  useChannelPins,
} from "../../../app/javascript/react/contexts/ChannelPinsContext";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { PinnedMessagesDialog } from "../../../app/javascript/react/components/dialogs/PinnedMessagesDialog";
import { Header } from "../../../app/javascript/react/components/layout/Header";
import { pinsService } from "../../../app/javascript/react/lib/services/pins";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { Channel, Message, Pin } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/pins", () => ({
  pinsService: { list: jest.fn(), pin: jest.fn(), unpin: jest.fn() },
}));

// Keeps the latest subscriber so a test can deliver a pin_update
let mockNotify: ((data: NotificationData) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    mockNotify = handler;
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = pinsService.list as jest.Mock;
const pin = pinsService.pin as jest.Mock;
const unpin = pinsService.unpin as jest.Mock;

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

const pinFor = (messageId: number, overrides: Partial<Pin> = {}): Pin => ({
  id: messageId * 10,
  message_id: messageId,
  channel_id: 3,
  thread_root_id: null,
  pinned_at: new Date().toISOString(),
  pinned_by: { id: 1, name: "Ada" },
  message: {
    id: messageId,
    excerpt: `Message ${messageId}`,
    created_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bea" },
  },
  ...overrides,
});

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === label || b.textContent === label
  );

const Location = () => <div data-testid="location">{useLocation().pathname + useLocation().search}</div>;

describe("pinned messages", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  // React Query hands a finished fetch to components in a setTimeout(0) batch
  // queued when the fetch resolves, which can be after flush()'s own timer.
  // Wait for the fetch to finish, then flush once more so that batch runs.
  const settle = async () => {
    do {
      await flush();
    } while (queryClient.isFetching() > 0);
    await flush();
  };

  const renderInChannel = async (element: React.ReactElement, withPins = true) => {
    queryClient = new QueryClient();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/channels/:id/*"
                element={
                  <>
                    {withPins ? (
                      <ChannelPinsProvider channelId={3}>{element}</ChannelPinsProvider>
                    ) : (
                      element
                    )}
                    <Location />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await settle();
  };

  beforeEach(() => {
    list.mockReset().mockResolvedValue({ success: true, pins: [] });
    pin.mockReset().mockResolvedValue({ success: true });
    unpin.mockReset().mockResolvedValue({ success: true });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    mockNotify = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("pins a message from the menu, then offers to unpin it", async () => {
    await renderInChannel(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    list.mockResolvedValue({ success: true, pins: [pinFor(12)] });

    await act(async () => button("Pin to channel")!.click());
    await settle();

    expect(pin).toHaveBeenCalledWith(3, 12);
    expect(toast.success).toHaveBeenCalledWith("Message pinned");
    // The menu closed on the click; it offers Unpin when opened again
    await openMoreMenu();
    expect(button("Pin to channel")).toBeUndefined();
    expect(button("Unpin from channel")).toBeDefined();
  });

  it("unpins a pinned reply from the menu", async () => {
    list.mockResolvedValue({ success: true, pins: [pinFor(15, { thread_root_id: 12 })] });
    await renderInChannel(
      <MessageContextMenu message={message({ id: 15, thread_root_id: 12 })} inThreadPanel />
    );
    await openMoreMenu();

    await act(async () => button("Unpin from channel")!.click());

    expect(unpin).toHaveBeenCalledWith(3, 15);
  });

  it("says conversation in a DM, as in Slack", async () => {
    list.mockResolvedValue({ success: true, pins: [pinFor(15)] });
    const InDirectMessage = ({ children }: { children: React.ReactNode }) => {
      const setPlace = useChannelPins()!.setPlace;
      React.useEffect(() => setPlace("conversation"), [setPlace]);
      return <>{children}</>;
    };
    await renderInChannel(
      <InDirectMessage>
        <MessageBottomSheet message={message()} isOpen onClose={() => {}} />
        <MessageBottomSheet message={message({ id: 15 })} isOpen onClose={() => {}} />
      </InDirectMessage>
    );

    expect(button("Pin to conversation")).toBeDefined();
    expect(button("Unpin from conversation")).toBeDefined();
    expect(button("Pin to channel")).toBeUndefined();
  });

  it("says so when pinning fails", async () => {
    pin.mockRejectedValue(new Error("boom"));
    await renderInChannel(<MessageContextMenu message={message()} />);
    await openMoreMenu();

    await act(async () => button("Pin to channel")!.click());

    expect(toast.error).toHaveBeenCalled();
  });

  it("offers Pin in the mobile bottom sheet too", async () => {
    await renderInChannel(<MessageBottomSheet message={message()} isOpen onClose={() => {}} />);

    await act(async () => button("Pin to channel")!.click());

    expect(pin).toHaveBeenCalledWith(3, 12);
  });

  it("offers no Pin for a deleted message or outside a channel page", async () => {
    await renderInChannel(<MessageContextMenu message={message({ deleted: true })} />);
    await openMoreMenu();
    expect(button("Pin to channel")).toBeUndefined();

    await renderInChannel(<MessageContextMenu message={message()} />, false);

    await openMoreMenu();
    expect(button("Pin to channel")).toBeUndefined();
  });

  it("lists pins newest first with author, excerpt and who pinned it, and opens one by its link", async () => {
    list.mockResolvedValue({
      success: true,
      pins: [
        pinFor(20, { pinned_by: { id: 4, name: "Cy" } }),
        pinFor(15, { thread_root_id: 12, message: { id: 15, excerpt: "A reply", created_at: "", user: { id: 5, name: "Dee" } } }),
      ],
    });
    await renderInChannel(<PinnedMessagesDialog isOpen onClose={() => {}} />);

    const entries = Array.from(
      document.querySelectorAll<HTMLElement>("[aria-label='Pinned messages'] li")
    ).map((li) => li.textContent);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toContain("Bea");
    expect(entries[0]).toContain("Message 20");
    expect(entries[0]).toContain("Pinned by Cy");
    expect(entries[1]).toContain("Dee");
    expect(entries[1]).toContain("in a thread");
    expect(entries[1]).toContain("A reply");

    await act(async () =>
      document.querySelectorAll<HTMLElement>("[aria-label='Pinned messages'] li button")[1].click()
    );

    expect(document.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/3/threads/12?message=15"
    );
  });

  it("says when nothing is pinned", async () => {
    await renderInChannel(<PinnedMessagesDialog isOpen onClose={() => {}} />);

    expect(document.body.textContent).toContain("Nothing is pinned yet");
  });

  it("shows the count on the Pinned messages item of the header's menu, and opens the list", async () => {
    const onShowPinned = jest.fn();
    await renderInChannel(
      <Header
        channel={{ id: 3, name: "general", kind: "public_channel" } as Channel}
        pinnedCount={2}
        onShowPinned={onShowPinned}
      />
    );

    // Not on the header itself: in the three-dot menu
    expect(button("Pinned messages (2)")).toBeUndefined();
    await act(async () => button("Channel actions")!.click());
    expect(document.querySelector("[data-testid='pinned-count']")?.textContent).toBe("2");
    await act(async () => button("Pinned messages (2)")!.click());

    expect(onShowPinned).toHaveBeenCalled();
  });

  it("shows no count on the Pinned messages item when nothing is pinned", async () => {
    await renderInChannel(
      <Header
        channel={{ id: 3, name: "general", kind: "public_channel" } as Channel}
        pinnedCount={0}
        onShowPinned={() => {}}
      />
    );

    await act(async () => button("Channel actions")!.click());
    const pinned = button("Pinned messages (0)")!;
    expect(pinned).not.toBeNull();
    expect(pinned.querySelector("[data-testid='pinned-count']")).toBeNull();
    expect(pinned.textContent).not.toContain("0");
  });

  it("refreshes the pins when a member pins or unpins in this channel", async () => {
    await renderInChannel(<MessageContextMenu message={message()} />);
    await openMoreMenu();
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue({ success: true, pins: [pinFor(12)] });

    await act(async () => mockNotify!({ type: "pin_update", channel_id: 9, message_id: 1 }));
    await settle();
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => mockNotify!({ type: "pin_update", channel_id: 3, message_id: 12 }));
    await settle();

    expect(list).toHaveBeenCalledTimes(2);
    expect(button("Unpin from channel")).toBeDefined();
  });
});
