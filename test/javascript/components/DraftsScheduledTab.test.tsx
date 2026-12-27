/**
 * The Drafts page's Drafts | Scheduled tabs (PCORE-810): Scheduled lists the
 * user's pending Send later messages across the organization, each opening
 * its channel or thread, with Cancel, Send now and Edit.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { DraftsPage } from "../../../app/javascript/react/components/pages/DraftsPage";
import { scheduledMessagesService } from "../../../app/javascript/react/lib/services/scheduledMessages";
import { ScheduledMessage } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/scheduledMessages", () => ({
  scheduledMessagesService: {
    listAll: jest.fn(),
    cancel: jest.fn().mockResolvedValue({ success: true }),
    sendNow: jest.fn().mockResolvedValue({ success: true, message_id: 1 }),
  },
}));

// The edit form's Trix editor is the Scheduled messages dialog's, tested there
jest.mock("../../../app/javascript/react/components/dialogs/ScheduledMessagesDialog", () => ({
  ScheduledMessageEditForm: ({ item }: { item: { id: number } }) => (
    <div data-testid="edit-form">Editing {item.id}</div>
  ),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({ data: [], isLoading: false }),
  useDirectMessages: () => ({ data: [], isLoading: false }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listAll = scheduledMessagesService.listAll as jest.Mock;
const cancel = scheduledMessagesService.cancel as jest.Mock;
const sendNow = scheduledMessagesService.sendNow as jest.Mock;

const scheduled = (overrides: Partial<ScheduledMessage>): ScheduledMessage => ({
  id: 1,
  channel_id: 3,
  organization_id: 7,
  content: "<div>Hello</div>",
  excerpt: "Hello",
  send_at: "2030-01-02T09:00:00Z",
  thread_root_id: null,
  also_in_channel: false,
  channel: { id: 3, name: "general", kind: "public_channel" },
  ...overrides,
});

const ITEMS = [
  scheduled({ id: 11, excerpt: "Standup notes" }),
  scheduled({
    id: 12,
    channel_id: 5,
    excerpt: "Lunch?",
    send_at: "2030-01-03T09:00:00Z",
    channel: { id: 5, name: "Grace", kind: "direct_message" },
  }),
  scheduled({ id: 13, thread_root_id: 90, excerpt: "In the thread", send_at: "2030-01-04T09:00:00Z" }),
];

const Location = () => {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
};

describe("Drafts page tabs", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    listAll.mockReset().mockResolvedValue({ success: true, scheduled_messages: ITEMS });
    cancel.mockClear();
    sendNow.mockClear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (path: string) => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/*"
              element={
                <>
                  <DraftsPage />
                  <Location />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const tab = (name: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("[role='tab']")).find(
      (button) => button.textContent === name
    )!;
  const location = () => container.querySelector("[data-testid='location']")!.textContent;
  const rows = () => Array.from(container.querySelectorAll("[aria-label='Scheduled messages'] li"));
  const button = (item: Element, name: string) =>
    Array.from(item.querySelectorAll<HTMLButtonElement>("button")).find(
      (candidate) => candidate.textContent === name
    )!;

  it("opens on Drafts, and Scheduled loads only when picked", async () => {
    await render("/organizations/7/drafts");

    expect(tab("Drafts").getAttribute("aria-selected")).toBe("true");
    expect(tab("Scheduled").getAttribute("aria-selected")).toBe("false");
    expect(container.textContent).toContain("No drafts.");
    expect(listAll).not.toHaveBeenCalled();

    await act(async () => tab("Scheduled").click());

    expect(location()).toBe("/organizations/7/drafts?tab=scheduled");
    expect(tab("Scheduled").getAttribute("aria-selected")).toBe("true");
    expect(listAll).toHaveBeenCalledTimes(1);
    expect(rows()).toHaveLength(3);
  });

  it("moves between the tabs with the arrow keys", async () => {
    await render("/organizations/7/drafts");

    await act(async () => {
      tab("Drafts").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });

    expect(location()).toBe("/organizations/7/drafts?tab=scheduled");
    expect(document.activeElement).toBe(tab("Scheduled"));

    await act(async () => {
      tab("Scheduled").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    });
    expect(location()).toBe("/organizations/7/drafts");
  });

  it("lists each one with its conversation and send time, and opens it", async () => {
    await render("/organizations/7/drafts?tab=scheduled");

    const items = rows();
    expect(items.map((li) => li.querySelector("a")!.getAttribute("href"))).toEqual([
      "/organizations/7/channels/3",
      "/organizations/7/channels/5",
      "/organizations/7/channels/3/threads/90",
    ]);
    expect(items[0].textContent).toMatch(/^#general·Sends .+Standup notes/);
    expect(items[1].textContent).toMatch(/^Grace·Sends .+Lunch\?/);
    expect(items[2].textContent).toMatch(/^#generalin thread·Sends .+In the thread/);
    expect(container.textContent).not.toContain("Drafts are kept in this browser only");

    act(() => items[2].querySelector("a")!.click());
    expect(location()).toBe("/organizations/7/channels/3/threads/90");
  });

  it("cancels one and sends one now, reloading the list", async () => {
    await render("/organizations/7/drafts?tab=scheduled");
    listAll.mockResolvedValue({ success: true, scheduled_messages: ITEMS.slice(1) });

    await act(async () => button(rows()[0], "Cancel").click());

    expect(cancel).toHaveBeenCalledWith(11);
    expect(listAll).toHaveBeenCalledTimes(2);
    expect(rows()).toHaveLength(2);

    await act(async () => button(rows()[0], "Send now").click());
    expect(sendNow).toHaveBeenCalledWith(12);
    expect(listAll).toHaveBeenCalledTimes(3);
  });

  it("edits one in a dialog", async () => {
    await render("/organizations/7/drafts?tab=scheduled");

    await act(async () => button(rows()[1], "Edit").click());

    expect(document.body.textContent).toContain("Edit scheduled message");
    expect(document.querySelector("[data-testid='edit-form']")!.textContent).toBe("Editing 12");
  });

  it("says how to schedule one when there are none", async () => {
    listAll.mockResolvedValue({ success: true, scheduled_messages: [] });
    await render("/organizations/7/drafts?tab=scheduled");

    expect(container.querySelector("[aria-label='Scheduled messages']")).toBeNull();
    expect(container.textContent).toContain("No scheduled messages.");
  });
});
