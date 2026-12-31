/**
 * /remind list's dialog: the user's pending reminders, a /remind me note
 * by its text and someone's message by whose and where, each with Delete,
 * and "You have no reminders." when there are none.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MessageRemindersProvider } from "../../../app/javascript/react/contexts/MessageRemindersContext";
import { RemindersListDialog } from "../../../app/javascript/react/components/messages/RemindersListDialog";
import { messageRemindersService } from "../../../app/javascript/react/lib/services/messageReminders";
import { formatReminderTime } from "../../../app/javascript/react/lib/utils/reminderPresets";
import type { MessageReminder } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({
  toast: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: { list: jest.fn(), create: jest.fn(), cancel: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ana" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = messageRemindersService.list as jest.Mock;
const cancel = messageRemindersService.cancel as jest.Mock;

const inAnHour = new Date(Date.now() + 60 * 60 * 1000).toISOString();

const note: MessageReminder = {
  id: 10,
  message_id: 1,
  channel_id: 4,
  thread_root_id: null,
  organization_id: 7,
  remind_at: inAnHour,
  channel: { id: 4, name: "Ana (you)", kind: "direct_message" },
  message: {
    id: 1,
    excerpt: "call Bo",
    created_at: "2026-12-31T10:00:00Z",
    user: { id: 1, name: "Ana" },
  },
};

const onMessage: MessageReminder = {
  ...note,
  id: 20,
  message_id: 2,
  channel_id: 3,
  channel: { id: 3, name: "design", kind: "public_channel" },
  message: { ...note.message, id: 2, excerpt: "Ship it", user: { id: 2, name: "Bea" } },
};

let container: HTMLDivElement;
let root: Root;

const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 50 && !check(); i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
  }
  expect(check()).toBe(true);
};

const render = (onClose = jest.fn()) => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter>
          <MessageRemindersProvider organizationId={7}>
            <RemindersListDialog open onClose={onClose} />
          </MessageRemindersProvider>
        </MemoryRouter>
      </QueryClientProvider>
    );
  });
};

const items = () =>
  Array.from(document.querySelectorAll('ul[aria-label="Your reminders"] li'));

beforeEach(() => {
  jest.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

describe("RemindersListDialog", () => {
  it("lists each reminder with when it fires, and Delete removes one", async () => {
    let reminders = [note, onMessage];
    list.mockImplementation(async () => ({ success: true, reminders }));
    cancel.mockImplementation(async (id: number) => {
      reminders = reminders.filter((r) => r.id !== id);
      return { success: true };
    });
    render();

    await waitFor(() => items().length === 2);
    const when = formatReminderTime(inAnHour);
    expect(items()[0].textContent).toBe(`${when}call BoDelete`);
    expect(items()[1].textContent).toBe(
      `${when} · Bea's message in #designShip itDelete`
    );
    expect(document.body.textContent).toContain("Only you can see these.");
    // The dialog, not Delete: a repeated Enter from the composer deletes nothing
    expect(document.activeElement?.getAttribute("role")).toBe("dialog");

    const del = document.querySelector<HTMLButtonElement>(
      'button[aria-label="Delete reminder: call Bo"]'
    )!;
    await act(async () => del.click());
    expect(cancel).toHaveBeenCalledWith(10);
    await waitFor(() => items().length === 1);
    expect(items()[0].textContent).toContain("Ship it");
  });

  it("says so when there are none", async () => {
    list.mockResolvedValue({ success: true, reminders: [] });
    render();
    await waitFor(() => document.body.textContent!.includes("You have no reminders."));
    expect(items()).toHaveLength(0);
  });
});
