/**
 * PCORE-217: "Remind me" from the message menu (desktop and phone) with four
 * times, the Reminders list on the Saved page with Cancel, and the toast and
 * browser notification when a reminder comes due.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { MessageRemindersProvider } from "../../../app/javascript/react/contexts/MessageRemindersContext";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { SavedMessagesPage } from "../../../app/javascript/react/components/pages/SavedMessagesPage";
import { messageRemindersService } from "../../../app/javascript/react/lib/services/messageReminders";
import {
  REMINDER_PRESETS,
  formatReminderTime,
} from "../../../app/javascript/react/lib/utils/reminderPresets";
import { openMoreMenu } from "../support/messageMoreMenu";
import { BrowserNotifications } from "../../../app/javascript/react/lib/utils/browserNotifications";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import type { Message, MessageReminder } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: { list: jest.fn(), create: jest.fn(), cancel: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/utils/browserNotifications", () => ({
  BrowserNotifications: { showNotification: jest.fn() },
}));

let notificationHandler: ((data: NotificationData) => void) | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: NotificationData) => void) => {
    notificationHandler = handler;
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = messageRemindersService.list as jest.Mock;
const create = messageRemindersService.create as jest.Mock;
const cancel = messageRemindersService.cancel as jest.Mock;
const showNotification = BrowserNotifications.showNotification as jest.Mock;

const message = (overrides: Partial<Message> = {}) =>
  ({
    id: 12,
    content: "<div>Hello</div>",
    user_id: 2,
    user: { id: 2, name: "Bea" },
    channel_id: 3,
    thread_root_id: null,
    created_at: "2026-10-22T10:00:00Z",
    updated_at: "2026-10-22T10:00:00Z",
    reactions: [],
    ...overrides,
  }) as unknown as Message;

const reminderFor = (messageId: number, overrides: Partial<MessageReminder> = {}): MessageReminder => ({
  id: messageId * 10,
  message_id: messageId,
  channel_id: 3,
  thread_root_id: null,
  organization_id: 7,
  remind_at: new Date(Date.now() + 60 * 60 * 1000).toISOString(),
  channel: { id: 3, name: "general", kind: "public_channel" },
  message: {
    id: messageId,
    excerpt: `Message ${messageId}`,
    created_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bea" },
  },
  ...overrides,
});

const listing = (reminders: MessageReminder[]) => ({ success: true, reminders });

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const button = (label: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.getAttribute("aria-label") === label || b.textContent === label
  );

const Location = () => <div data-testid="location">{useLocation().pathname + useLocation().search}</div>;

describe("reminder presets", () => {
  const now = new Date(2026, 9, 28, 22, 30);
  const at = (id: string) => REMINDER_PRESETS.find((p) => p.id === id)!.at(now);

  it("offers four times", () => {
    expect(REMINDER_PRESETS.map((p) => p.label)).toEqual([
      "In 20 minutes",
      "In 1 hour",
      "In 3 hours",
      "Tomorrow at 9 AM",
    ]);
  });

  it("counts from now, and tomorrow is 9 AM in the browser's time zone", () => {
    expect(at("20m")).toEqual(new Date(2026, 9, 28, 22, 50));
    expect(at("1h")).toEqual(new Date(2026, 9, 28, 23, 30));
    expect(at("3h")).toEqual(new Date(2026, 9, 29, 1, 30));
    expect(at("tomorrow")).toEqual(new Date(2026, 9, 29, 9, 0));
  });

  it("says when a reminder is due", async () => {
    const today = new Date();
    today.setHours(23, 59, 0, 0);
    const tomorrow = new Date(today);
    tomorrow.setDate(tomorrow.getDate() + 1);
    tomorrow.setHours(9, 0, 0, 0);

    expect(formatReminderTime(today)).toBe("today at 11:59 PM");
    expect(formatReminderTime(tomorrow)).toBe("tomorrow at 9:00 AM");
  });
});

describe("message reminders", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  const settle = async () => {
    do {
      await flush();
    } while (queryClient.isFetching() > 0);
    await flush();
  };

  const render = async (element: React.ReactElement, { path = "/organizations/7/channels/3" } = {}) => {
    queryClient = new QueryClient();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/*"
                element={
                  <>
                    <MessageRemindersProvider organizationId={7}>{element}</MessageRemindersProvider>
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
    list.mockReset().mockResolvedValue(listing([]));
    create.mockReset().mockResolvedValue({ success: true });
    cancel.mockReset().mockResolvedValue({ success: true });
    showNotification.mockReset();
    (toast as unknown as jest.Mock).mockReset();
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    notificationHandler = undefined;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("sets a reminder for tomorrow at 9 AM from the message menu", async () => {
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    expect(document.querySelector("[role='menu']")).toBeNull();

    // Remind me, under More (PCORE-415), swaps that menu for the times
    await openMoreMenu();
    await act(async () => button("Remind me")!.click());
    expect(document.querySelector("[role='menu'][aria-label='More actions']")).toBeNull();
    const items = Array.from(document.querySelectorAll("[role='menuitem']")).map((i) => i.textContent);
    expect(items).toEqual(["In 20 minutes", "In 1 hour", "In 3 hours", "Tomorrow at 9 AM"]);

    await act(async () => button("Tomorrow at 9 AM")!.click());
    await settle();

    const expected = new Date();
    expected.setDate(expected.getDate() + 1);
    expected.setHours(9, 0, 0, 0);
    expect(create).toHaveBeenCalledWith(12, expected);
    expect(toast.success).toHaveBeenCalledWith("Reminder set for tomorrow at 9:00 AM");
    expect(document.querySelector("[role='menu']")).toBeNull();
    // Refetched so the Reminders list has it
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("sets a reminder in 20 minutes from now", async () => {
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    const before = Date.now();

    await act(async () => button("Remind me")!.click());
    await act(async () => button("In 20 minutes")!.click());
    await settle();

    const at = (create.mock.calls[0][1] as Date).getTime();
    expect(at).toBeGreaterThanOrEqual(before + 20 * 60 * 1000);
    expect(at).toBeLessThanOrEqual(Date.now() + 20 * 60 * 1000);
  });

  it("says so when the reminder can't be set", async () => {
    create.mockRejectedValue(new Error("Remind at must be in the future"));
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();

    await act(async () => button("Remind me")!.click());
    await act(async () => button("In 1 hour")!.click());
    await settle();

    expect(toast.error).toHaveBeenCalledWith("Remind at must be in the future");
  });

  it("offers no reminder for a deleted message", async () => {
    await render(<MessageContextMenu message={message({ deleted: true } as Partial<Message>)} currentUserId={1} />);
    await openMoreMenu();

    expect(button("Remind me")).toBeUndefined();
  });

  it("offers no reminder outside an organization's pages", async () => {
    queryClient = new QueryClient();
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <MessageContextMenu message={message()} currentUserId={1} />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });

    expect(button("Remind me")).toBeUndefined();
  });

  it("sets a reminder from the phone menu", async () => {
    const onClose = jest.fn();
    await render(<MessageBottomSheet message={message()} currentUserId={1} isOpen onClose={onClose} />);
    expect(button("In 3 hours")).toBeUndefined();

    await act(async () => button("Remind me")!.click());
    expect(button("Remind me")!.getAttribute("aria-expanded")).toBe("true");
    await act(async () => button("In 3 hours")!.click());
    await settle();

    expect(create).toHaveBeenCalledWith(12, expect.any(Date));
    expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Reminder set for /));
  });

  it("lists pending reminders on the Saved page, each with Cancel", async () => {
    list.mockResolvedValue(
      listing([
        reminderFor(12),
        reminderFor(21, { channel_id: 4, thread_root_id: 20, channel: { id: 4, name: "Cy", kind: "direct_message" } }),
      ])
    );
    await render(<SavedMessagesPage />, { path: "/organizations/7/saved" });

    const rows = Array.from(document.querySelectorAll("[aria-label='Reminders'] li"));
    expect(rows.map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual([
      "/organizations/7/channels/3?message=12",
      "/organizations/7/channels/4/threads/20?message=21",
    ]);
    expect(rows[0].textContent).toContain("Bea");
    expect(rows[0].textContent).toContain("#general");
    expect(rows[0].textContent).toMatch(/Reminds you (today|tomorrow) at/);
    expect(rows[1].textContent).toContain("inCy(thread)");

    list.mockResolvedValue(listing([reminderFor(21)]));
    await act(async () => (rows[0].querySelector("button") as HTMLButtonElement).click());
    await settle();

    expect(cancel).toHaveBeenCalledWith(120);
    expect(toast.success).toHaveBeenCalledWith("Reminder cancelled");
    expect(document.querySelectorAll("[aria-label='Reminders'] li")).toHaveLength(1);
  });

  it("leaves the Reminders section out when there are none", async () => {
    await render(<SavedMessagesPage />, { path: "/organizations/7/saved" });

    expect(document.querySelector("[aria-label='Reminders']")).toBeNull();
  });

  it("shows a due reminder as a toast that opens the message", async () => {
    await render(<span />);
    const reminder = reminderFor(21, { channel_id: 4, thread_root_id: 20, organization_id: 9 });

    await act(async () => notificationHandler!({ type: "message_reminder", reminder }));

    expect(toast).toHaveBeenCalledWith(
      "Reminder: Bea: Message 21",
      expect.objectContaining({ action: expect.objectContaining({ label: "View message" }) })
    );
    const options = (toast as unknown as jest.Mock).mock.calls[0][1];
    await act(async () => options.action.onClick());
    expect(document.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/9/channels/4/threads/20?message=21"
    );
    // The page is in front, so the toast is enough
    expect(showNotification).not.toHaveBeenCalled();
  });

  it("also shows a browser notification when the page is in the background", async () => {
    await render(<span />);
    // test/javascript/setup.js makes it writable
    const doc = document as unknown as { visibilityState: string };
    doc.visibilityState = "hidden";

    try {
      await act(async () => notificationHandler!({ type: "message_reminder", reminder: reminderFor(12) }));
    } finally {
      doc.visibilityState = "visible";
    }

    expect(showNotification).toHaveBeenCalledWith("Reminder", {
      body: "Bea: Message 12",
      tag: "message-reminder-120",
      data: { url: "/organizations/7/channels/3?message=12" },
    });
  });

  it("ignores other notifications", async () => {
    await render(<span />);

    await act(async () => notificationHandler!({ type: "new_message" }));

    expect(toast).not.toHaveBeenCalled();
  });
});
