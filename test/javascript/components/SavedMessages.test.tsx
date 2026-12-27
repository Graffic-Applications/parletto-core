/**
 * Save and unsave from the message menu (desktop and mobile), the
 * bookmark on saved messages, the sidebar's Saved entry with its count, and
 * the Saved page, with Remind me, Change and Cancel on its rows.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { toast } from "sonner";
import { SavedMessagesProvider } from "../../../app/javascript/react/contexts/SavedMessagesContext";
import { MessageRemindersProvider } from "../../../app/javascript/react/contexts/MessageRemindersContext";
import { MessageContextMenu } from "../../../app/javascript/react/components/messages/MessageContextMenu";
import { MessageBottomSheet } from "../../../app/javascript/react/components/messages/MessageBottomSheet";
import { Message as MessageRow } from "../../../app/javascript/react/components/messages/Message";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { SavedMessagesPage } from "../../../app/javascript/react/components/pages/SavedMessagesPage";
import { savedMessagesService } from "../../../app/javascript/react/lib/services/savedMessages";
import { messageRemindersService } from "../../../app/javascript/react/lib/services/messageReminders";
import { toDateTimeLocal } from "../../../app/javascript/react/lib/utils/sendLaterPresets";
import type { Message, MessageReminder, SavedMessage } from "../../../app/javascript/react/types";
import { openMoreMenu } from "../support/messageMoreMenu";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// The sidebar's Threads dot
jest.mock("../../../app/javascript/react/lib/services/threads", () => ({
  threadsService: {
    list: jest.fn().mockResolvedValue({ threads: [], page: 1, has_more: false }),
    unread: jest.fn().mockResolvedValue({ unread_threads: 0 }),
  },
}));

// The organization's custom emoji
jest.mock("../../../app/javascript/react/lib/services/customEmojis", () => ({
  customEmojisService: {
    list: jest.fn().mockResolvedValue({ success: true, custom_emojis: [] }),
  },
}));

// The sidebar's own sections
jest.mock("../../../app/javascript/react/lib/services/sidebarSections", () => ({
  sidebarSectionsService: {
    list: jest.fn().mockResolvedValue({ sidebar_sections: [] }),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/savedMessages", () => ({
  savedMessagesService: { list: jest.fn(), save: jest.fn(), unsave: jest.fn(), setCompleted: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: {
    list: jest.fn().mockResolvedValue({ success: true, reminders: [] }),
    create: jest.fn(),
    cancel: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" }, loading: false }),
  useOptionalOrganization: () => ({ currentOrganization: { id: 7, name: "Org" }, loading: false }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ unreadCounts: {}, organizationCounts: {} }),
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [], isLoading: false }),
  useDirectMessages: () => ({ data: [], isLoading: false }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/layout/OrganizationsSidebar", () => ({
  OrganizationsSidebar: () => null,
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = savedMessagesService.list as jest.Mock;
const save = savedMessagesService.save as jest.Mock;
const unsave = savedMessagesService.unsave as jest.Mock;
const setCompleted = savedMessagesService.setCompleted as jest.Mock;
const listReminders = messageRemindersService.list as jest.Mock;
const createReminder = messageRemindersService.create as jest.Mock;
const cancelReminder = messageRemindersService.cancel as jest.Mock;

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

const savedFor = (messageId: number, overrides: Partial<SavedMessage> = {}): SavedMessage => ({
  id: messageId * 10,
  message_id: messageId,
  channel_id: 3,
  thread_root_id: null,
  saved_at: new Date().toISOString(),
  completed_at: null,
  channel: { id: 3, name: "general", kind: "public_channel" },
  message: {
    id: messageId,
    excerpt: `Message ${messageId}`,
    created_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bea" },
  },
  ...overrides,
});

const reminderFor = (messageId: number, remindAt: Date): MessageReminder => ({
  id: messageId * 100,
  message_id: messageId,
  channel_id: 3,
  thread_root_id: null,
  organization_id: 7,
  remind_at: remindAt.toISOString(),
  channel: { id: 3, name: "general", kind: "public_channel" },
  message: {
    id: messageId,
    excerpt: `Message ${messageId}`,
    created_at: "2026-10-22T10:00:00Z",
    user: { id: 2, name: "Bea" },
  },
});

// A controlled input takes a value React sees through the native setter
const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

const listing = (entries: SavedMessage[]) => ({
  success: true,
  saved_messages: entries,
  message_ids: entries.map((e) => e.message_id),
  completed_message_ids: entries.filter((e) => e.completed_at).map((e) => e.message_id),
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

describe("saved messages", () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  // See PinnedMessages.test.tsx: wait for the fetch, then flush its batch
  const settle = async () => {
    do {
      await flush();
    } while (queryClient.isFetching() > 0);
    await flush();
  };

  const render = async (element: React.ReactElement, { path = "/organizations/7/channels/3", provider = true } = {}) => {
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
                    {provider ? (
                      <SavedMessagesProvider organizationId={7}>{element}</SavedMessagesProvider>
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
    list.mockReset().mockResolvedValue(listing([]));
    save.mockReset().mockResolvedValue({ success: true });
    unsave.mockReset().mockResolvedValue({ success: true });
    setCompleted.mockReset().mockResolvedValue({ success: true });
    listReminders.mockReset().mockResolvedValue({ success: true, reminders: [] });
    createReminder.mockReset().mockResolvedValue({ success: true });
    cancelReminder.mockReset().mockResolvedValue({ success: true });
    (toast.success as jest.Mock).mockReset();
    (toast.error as jest.Mock).mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("saves a message from the menu, then offers to unsave it", async () => {
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    expect(button("Unsave message")).toBeUndefined();
    list.mockResolvedValue(listing([savedFor(12)]));

    await act(async () => button("Save message")!.click());
    await settle();

    expect(save).toHaveBeenCalledWith(12);
    expect(toast.success).toHaveBeenCalledWith("Message saved");
    // The menu closed on the click; it offers Unsave when opened again
    await openMoreMenu();
    expect(button("Save message")).toBeUndefined();
    expect(button("Unsave message")).toBeDefined();
  });

  it("unsaves a saved message from the menu", async () => {
    list.mockResolvedValue(listing([savedFor(12)]));
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    list.mockResolvedValue(listing([]));

    await act(async () => button("Unsave message")!.click());
    await settle();

    expect(unsave).toHaveBeenCalledWith(12);
    await openMoreMenu();
    expect(button("Save message")).toBeDefined();
  });

  it("offers Save or Unsave by state in the phone menu", async () => {
    list.mockResolvedValue(listing([savedFor(12)]));
    await render(
      <>
        <MessageBottomSheet message={message()} currentUserId={1} isOpen onClose={() => {}} />
        <MessageBottomSheet message={message({ id: 13 })} currentUserId={1} isOpen onClose={() => {}} />
      </>
    );

    const labels = Array.from(document.querySelectorAll("button")).map((b) => b.textContent);
    expect(labels).toContain("Unsave message");
    expect(labels).toContain("Save message");
    // Only the saved one can be checked off
    expect(labels.filter((label) => label === "Mark complete")).toHaveLength(1);
  });

  it("has no Save action without the organization's saved messages, or on a deleted message", async () => {
    await render(<MessageContextMenu message={message()} currentUserId={1} />, { provider: false });
    await openMoreMenu();
    expect(button("Save message")).toBeUndefined();

    await render(<MessageContextMenu message={message({ deleted: true })} currentUserId={1} />);

    await openMoreMenu();
    expect(button("Save message")).toBeUndefined();
  });

  it("marks saved messages with a bookmark", async () => {
    list.mockResolvedValue(listing([savedFor(12)]));
    await render(
      <>
        <MessageRow message={message()} currentUserId={1} />
        <MessageRow message={message({ id: 13 })} currentUserId={1} />
      </>
    );

    const marker = (id: number) =>
      document.querySelector(`[data-message-id="${id}"] [data-testid="saved-marker"]`);
    expect(marker(12)?.textContent).toBe("Saved");
    expect(marker(13)).toBeNull();
  });

  it("shows Saved in the sidebar with the count read as saved messages", async () => {
    list.mockResolvedValue(listing([savedFor(12), savedFor(13)]));
    await render(<Layout><span>content</span></Layout>, { path: "/organizations/7/channels/3", provider: false });

    const saved = Array.from(document.querySelectorAll("a")).find((a) =>
      a.textContent?.startsWith("Saved")
    )!;
    expect(saved.getAttribute("href")).toBe("/organizations/7/saved");
    expect(saved.textContent).toBe("Saved2 saved messages");
  });

  it("shows Saved without a badge when nothing is saved", async () => {
    await render(<Layout><span>content</span></Layout>, { provider: false });

    const saved = Array.from(document.querySelectorAll("a")).find((a) => a.textContent === "Saved");
    expect(saved).toBeDefined();
  });

  it("refetches the list when the Saved page opens", async () => {
    const Opener = () => {
      const [open, setOpen] = React.useState(false);
      return open ? <SavedMessagesPage /> : <button onClick={() => setOpen(true)}>Open</button>;
    };
    await render(<Opener />, { path: "/organizations/7/saved" });
    expect(list).toHaveBeenCalledTimes(1);
    list.mockResolvedValue(listing([savedFor(12)]));

    await act(async () => button("Open")!.click());
    await settle();

    // The context's list again, for the counts, and the In progress tab's
    expect(list).toHaveBeenCalledTimes(3);
    expect(list).toHaveBeenCalledWith("in_progress");
    expect(document.querySelectorAll("[aria-label='Saved messages'] li")).toHaveLength(1);
  });

  it("lists saved messages on the Saved page, linking to each", async () => {
    list.mockResolvedValue(
      listing([
        savedFor(21, { thread_root_id: 20 }),
        savedFor(12, { channel: { id: 4, name: "Bea", kind: "direct_message" }, channel_id: 4 }),
      ])
    );
    await render(<SavedMessagesPage />, { path: "/organizations/7/saved" });

    const rows = Array.from(document.querySelectorAll("[aria-label='Saved messages'] li"));
    expect(rows.map((r) => r.querySelector("a")!.getAttribute("href"))).toEqual([
      "/organizations/7/channels/3/threads/20?message=21",
      "/organizations/7/channels/4?message=12",
    ]);
    expect(rows[0].textContent).toContain("in#general");
    expect(rows[1].textContent).toContain("inBea");

    list.mockResolvedValue(listing([savedFor(12, { channel: { id: 4, name: "Bea", kind: "direct_message" }, channel_id: 4 })]));
    await act(async () => (rows[0].querySelector("button[aria-label='Unsave message']") as HTMLButtonElement).click());
    await settle();

    expect(unsave).toHaveBeenCalledWith(21);
    expect(document.querySelectorAll("[aria-label='Saved messages'] li")).toHaveLength(1);
  });

  it("explains the empty Saved page", async () => {
    await render(<SavedMessagesPage />, { path: "/organizations/7/saved" });

    expect(document.body.textContent).toContain(
      "Nothing saved yet. Save a message from its menu to find it here."
    );
  });

  it("marks a saved message complete, and Completed moves it back", async () => {
    const done = savedFor(12, { completed_at: new Date().toISOString() });
    list.mockImplementation((status?: string) =>
      Promise.resolve(
        status === "completed" ? listing([done]) : status === "in_progress" ? listing([savedFor(13)]) : listing([savedFor(13), done])
      )
    );
    await render(
      <>
        <SavedMessagesPage />
        <Layout><span>content</span></Layout>
      </>,
      { path: "/organizations/7/saved" }
    );

    // In progress is the default tab, and the sidebar counts only it
    const tabs = Array.from(document.querySelectorAll("[role='tab']"));
    expect(tabs.map((t) => [t.textContent, t.getAttribute("aria-selected")])).toEqual([
      ["In progress", "true"],
      ["Completed", "false"],
    ]);
    const rows = Array.from(document.querySelectorAll("[aria-label='Saved messages'] li"));
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining("Message 13")]);
    const savedLink = Array.from(document.querySelectorAll("a")).find((a) => a.textContent?.startsWith("Saved"));
    expect(savedLink!.textContent).toMatch(/^Saved\s*1/);

    await act(async () => (rows[0].querySelector("button[aria-label='Mark complete']") as HTMLButtonElement).click());
    await settle();
    expect(setCompleted).toHaveBeenCalledWith(13, true);
    expect(toast.success).toHaveBeenCalledWith("Marked complete");

    await act(async () => (tabs[1] as HTMLButtonElement).click());
    await settle();

    expect(document.querySelector("[data-testid='location']")!.textContent).toBe("/organizations/7/saved?tab=completed");
    const completed = Array.from(document.querySelectorAll("[aria-label='Completed saved messages'] li"));
    expect(completed).toHaveLength(1);
    expect(completed[0].textContent).toContain("Completed");
    await act(async () => (completed[0].querySelector("button[aria-label='Move to In progress']") as HTMLButtonElement).click());
    await settle();
    expect(setCompleted).toHaveBeenCalledWith(12, false);

    await act(async () => (completed[0].querySelector("button[aria-label='Unsave message']") as HTMLButtonElement).click());
    await settle();
    expect(unsave).toHaveBeenCalledWith(12);
  });

  describe("Remind me on a saved row", () => {
    const renderPage = () =>
      render(
        <MessageRemindersProvider organizationId={7}>
          <SavedMessagesPage />
        </MessageRemindersProvider>,
        { path: "/organizations/7/saved" }
      );
    const row = () => document.querySelector("[aria-label='Saved messages'] li") as HTMLElement;
    const inRow = (label: string) =>
      Array.from(row().querySelectorAll("button")).find(
        (b) => b.getAttribute("aria-label") === label || b.textContent === label
      );
    const menuItems = () =>
      Array.from(document.querySelectorAll("[role='menuitem']")).map((i) => i.textContent);
    const menuItem = (label: string) =>
      Array.from(document.querySelectorAll<HTMLButtonElement>("[role='menuitem']")).find(
        (i) => i.textContent === label
      )!;

    beforeEach(() => list.mockResolvedValue(listing([savedFor(12)])));

    it("sets one from the row's menu, then says when it is due", async () => {
      await renderPage();

      expect(row().textContent).not.toContain("Due");
      expect(inRow("Change reminder")).toBeUndefined();
      const remindMe = inRow("Remind me")!;
      expect(remindMe.getAttribute("aria-haspopup")).toBe("menu");
      await act(async () => remindMe.click());
      expect(menuItems()).toEqual([
        "In 20 minutes",
        "In 1 hour",
        "In 3 hours",
        "Tomorrow at 9 AM",
        "Custom time…",
      ]);

      const due = new Date(Date.now() + 60 * 60 * 1000);
      listReminders.mockResolvedValue({ success: true, reminders: [reminderFor(12, due)] });
      await act(async () => menuItem("In 1 hour").click());
      await settle();

      expect(createReminder).toHaveBeenCalledWith(12, expect.any(Date));
      const at = createReminder.mock.calls[0][1] as Date;
      expect(Math.abs(at.getTime() - due.getTime())).toBeLessThan(5000);
      expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Reminder set for /));
      // The row has it now, and the Reminders list above leaves it out
      expect(row().textContent).toMatch(/Due (today|tomorrow) at /);
      expect(inRow("Remind me")).toBeUndefined();
      expect(inRow("Change reminder")!.textContent).toBe("Change");
      expect(inRow("Cancel reminder")!.textContent).toBe("Cancel");
      expect(document.querySelector("[aria-label='Reminders']")).toBeNull();
    });

    it("cancels a pending one", async () => {
      listReminders.mockResolvedValue({
        success: true,
        reminders: [reminderFor(12, new Date(Date.now() + 60 * 60 * 1000))],
      });
      await renderPage();

      listReminders.mockResolvedValue({ success: true, reminders: [] });
      await act(async () => inRow("Cancel reminder")!.click());
      await settle();

      expect(cancelReminder).toHaveBeenCalledWith(1200);
      expect(row().textContent).not.toContain("Due");
      expect(inRow("Remind me")).toBeDefined();
    });

    it("changes a pending one: the new time is set, then the old one cancelled", async () => {
      listReminders.mockResolvedValue({
        success: true,
        reminders: [reminderFor(12, new Date(Date.now() + 60 * 60 * 1000))],
      });
      await renderPage();

      await act(async () => inRow("Change reminder")!.click());
      expect(menuItems()).toContain("In 3 hours");
      const later = new Date(Date.now() + 3 * 60 * 60 * 1000);
      const changed = { ...reminderFor(12, later), id: 1201 };
      listReminders.mockResolvedValue({ success: true, reminders: [changed] });
      await act(async () => menuItem("In 3 hours").click());
      await settle();

      expect(createReminder).toHaveBeenCalledWith(12, expect.any(Date));
      expect(cancelReminder).toHaveBeenCalledWith(1200);
      expect(createReminder.mock.invocationCallOrder[0]).toBeLessThan(
        cancelReminder.mock.invocationCallOrder[0]
      );
      expect(toast.success).toHaveBeenCalledWith(expect.stringMatching(/^Reminder changed to /));
      expect(row().textContent).toContain("Due");
    });

    it("keeps the pending one when the new time can't be set", async () => {
      listReminders.mockResolvedValue({
        success: true,
        reminders: [reminderFor(12, new Date(Date.now() + 60 * 60 * 1000))],
      });
      createReminder.mockRejectedValue(new Error("nope"));
      await renderPage();

      await act(async () => inRow("Change reminder")!.click());
      await act(async () => menuItem("In 3 hours").click());
      await settle();

      expect(cancelReminder).not.toHaveBeenCalled();
      expect(toast.error).toHaveBeenCalled();
    });

    it("sets a custom time within a week", async () => {
      await renderPage();

      await act(async () => inRow("Remind me")!.click());
      await act(async () => menuItem("Custom time…").click());
      const dialog = document.querySelector("[role='dialog']") as HTMLElement;
      expect(dialog.textContent).toContain("Remind me");
      const input = dialog.querySelector("input[type='datetime-local']") as HTMLInputElement;
      const submit = () =>
        Array.from(dialog.querySelectorAll("button")).find((b) => b.textContent === "Set time")!;

      // More than a week out is more than the server takes
      const tooLate = new Date(Date.now() + 8 * 24 * 60 * 60 * 1000);
      await act(async () => typeInto(input, toDateTimeLocal(tooLate)));
      expect(dialog.textContent).toContain("Pick a time within a week.");
      expect(submit().disabled).toBe(true);

      const at = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000);
      at.setSeconds(0, 0);
      await act(async () => typeInto(input, toDateTimeLocal(at)));
      expect(submit().disabled).toBe(false);
      await act(async () => submit().click());
      await settle();

      expect(createReminder).toHaveBeenCalledWith(12, at);
      expect(document.querySelector("[role='dialog']")).toBeNull();
    });
  });

  it("explains an empty Completed tab", async () => {
    await render(<SavedMessagesPage />, { path: "/organizations/7/saved?tab=completed" });

    expect(list).toHaveBeenCalledWith("completed");
    expect(document.body.textContent).toContain("Nothing completed yet.");
  });

  it("offers Mark complete for a saved message in its menu", async () => {
    list.mockResolvedValue(listing([savedFor(12)]));
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    expect(button("Mark complete")).toBeDefined();
    await act(async () => button("Mark complete")!.click());
    await settle();
    expect(setCompleted).toHaveBeenCalledWith(12, true);
  });

  it("offers Move to In progress in a completed message's menu", async () => {
    list.mockResolvedValue(listing([savedFor(12, { completed_at: new Date().toISOString() })]));
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    expect(button("Mark complete")).toBeUndefined();
    expect(button("Move to In progress")).toBeDefined();
  });

  it("offers no Mark complete for a message that isn't saved", async () => {
    await render(<MessageContextMenu message={message()} currentUserId={1} />);
    await openMoreMenu();
    expect(button("Mark complete")).toBeUndefined();
  });
});
