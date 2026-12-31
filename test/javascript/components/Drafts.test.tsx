/**
 * A pencil on sidebar rows with an unsent draft, the sidebar's
 * Drafts entry with its count, and the Drafts page that opens or discards each
 * draft.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { DraftsPage } from "../../../app/javascript/react/components/pages/DraftsPage";
import { writeDraft } from "../../../app/javascript/react/lib/utils/drafts";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

// The sidebar's Threads dot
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

jest.mock("../../../app/javascript/react/lib/services/messageReminders", () => ({
  messageRemindersService: {
    list: jest.fn().mockResolvedValue({ success: true, reminders: [] }),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" }, loading: false }),
}));

// Unread per channel, set by a test
let mockUnreadCounts: Record<number, number> = {};
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ unreadCounts: mockUnreadCounts, organizationCounts: {} }),
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/lib/hooks/useChannels", () => ({
  useChannels: () => ({
    data: [
      { id: 3, name: "general", kind: "public_channel" },
      { id: 4, name: "random", kind: "public_channel" },
    ],
    isLoading: false,
  }),
  useDirectMessages: () => ({
    data: [{ id: 5, name: "Grace", kind: "direct_message", dm_user_ids: [2] }],
    isLoading: false,
  }),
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

const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

describe("drafts", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    window.localStorage.clear();
    mockUnreadCounts = {};
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (element: React.ReactElement, path = "/organizations/7/channels/3") => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route
                path="/organizations/:organizationId/*"
                element={
                  <>
                    {element}
                    <Location />
                  </>
                }
              />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;
  const marker = (name: string) => row(name).querySelector("[data-testid='draft-marker']");

  describe("sidebar", () => {
    it("shows a pencil on rows with a draft and counts them on Drafts", async () => {
      writeDraft("draft:1:7:channel:4", "<div>Half a thought</div>");
      writeDraft("draft:1:7:thread:90", "<div>A reply</div>", 3);
      writeDraft("draft:1:8:channel:3", "<div>Other org</div>");
      await render(<Layout><span>content</span></Layout>);

      expect(marker("random")?.getAttribute("aria-label")).toBe("Draft");
      expect(marker("random")?.getAttribute("title")).toBe("Draft");
      // At the row's right end, where a badge would be; the name is unchanged
      expect(row("random").lastElementChild).toBe(marker("random"));
      expect(row("random").textContent).toBe("random");
      // A thread draft isn't the channel's composer
      expect(marker("general")).toBeNull();
      expect(marker("Grace")).toBeNull();

      const drafts = row("Drafts");
      expect(drafts.getAttribute("href")).toBe("/organizations/7/drafts");
      expect(drafts.textContent).toMatch(/^Drafts\s*2\s*drafts$/);
    });

    it("updates as drafts are written and cleared, here and in other tabs", async () => {
      await render(<Layout><span>content</span></Layout>);
      expect(marker("Grace")).toBeNull();
      expect(row("Drafts").textContent).toBe("Drafts");

      act(() => writeDraft("draft:1:7:channel:5", "<div>Hi Grace</div>"));
      expect(marker("Grace")).not.toBeNull();
      expect(row("Drafts").textContent).toMatch(/1\s*draft$/);

      act(() => writeDraft("draft:1:7:channel:5", ""));
      expect(marker("Grace")).toBeNull();

      // Another tab: the storage event comes after the change
      window.localStorage.setItem("draft:1:7:channel:3", "<div>Elsewhere</div>");
      act(() => {
        window.dispatchEvent(new StorageEvent("storage", { key: "draft:1:7:channel:3" }));
      });
      expect(marker("general")).not.toBeNull();
    });

    // As in Slack: the badge or the bold unread row wins, and the pencil
    // comes back once the channel is read (PCORE-921)
    it("hides the pencil while the channel or DM has unread", async () => {
      writeDraft("draft:1:7:channel:4", "<div>Half a thought</div>");
      writeDraft("draft:1:7:channel:5", "<div>Hi Grace</div>");
      mockUnreadCounts = { 4: 2, 5: 1 };
      await render(<Layout><span>content</span></Layout>);

      expect(marker("random")).toBeNull();
      expect(marker("Grace")).toBeNull();
      expect(row("Grace").textContent).toMatch(/1\s*unread message$/);

      mockUnreadCounts = {};
      await render(<Layout><span>content</span></Layout>);
      expect(marker("random")).not.toBeNull();
      expect(marker("Grace")).not.toBeNull();
    });

    it("shows the pencil on the open channel's row too", async () => {
      writeDraft("draft:1:7:channel:3", "<div>Still typing</div>");
      await render(<Layout><span>content</span></Layout>, "/organizations/7/channels/3");

      expect(row("general").getAttribute("aria-current")).toBe("page");
      expect(marker("general")).not.toBeNull();
    });
  });

  describe("page", () => {
    it("lists each draft with its conversation, opens it, and discards it", async () => {
      jest.useFakeTimers({ doNotFake: ["setTimeout", "queueMicrotask", "nextTick", "setImmediate"] })
        .setSystemTime(new Date("2026-10-28T12:00:00Z"));
      writeDraft("draft:1:7:channel:4", "<div>Half a <em>thought</em></div>");
      jest.setSystemTime(new Date("2026-10-28T12:10:00Z"));
      writeDraft("draft:1:7:thread:90", "<div>A reply</div>", 3);
      // Saved before drafts had a time or knew a thread's channel
      window.localStorage.setItem("draft:1:7:thread:91", "<div>Old reply</div>");
      window.localStorage.setItem("draft:1:7:channel:5", "<div>Old DM</div>");
      writeDraft("draft:1:8:channel:4", "<div>Other org</div>");
      // Another user who used this browser
      writeDraft("draft:2:7:channel:4", "<div>Someone else's</div>");
      jest.setSystemTime(new Date("2026-10-28T12:20:00Z"));

      await render(<DraftsPage />, "/organizations/7/drafts");
      jest.useRealTimers();

      const items = Array.from(container.querySelectorAll("[aria-label='Drafts'] li"));
      expect(items.map((li) => li.querySelector("a")?.getAttribute("href") ?? null)).toEqual([
        "/organizations/7/channels/3/threads/90",
        "/organizations/7/channels/4",
        null,
        "/organizations/7/channels/5",
      ]);
      expect(items[0].textContent).toMatch(/^#general\s*\(thread\)·10 minutes agoA reply/);
      expect(items[1].textContent).toMatch(/^#random·20 minutes agoHalf a thought/);
      expect(items[2].textContent).toMatch(/^A threadOld reply/);
      expect(items[3].textContent).toMatch(/^GraceOld DM/);
      expect(container.textContent).toContain("Drafts are kept in this browser only");

      const discard = container.querySelector<HTMLButtonElement>(
        "button[aria-label='Discard draft in #random']"
      )!;
      act(() => discard.click());
      expect(window.localStorage.getItem("draft:1:7:channel:4")).toBeNull();
      expect(container.querySelectorAll("[aria-label='Drafts'] li")).toHaveLength(3);

      act(() => container.querySelector<HTMLAnchorElement>("[aria-label='Drafts'] a")!.click());
      expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
        "/organizations/7/channels/3/threads/90"
      );
    });

    it("says how drafts get there when there are none", async () => {
      await render(<DraftsPage />, "/organizations/7/drafts");

      expect(container.querySelector("[aria-label='Drafts']")).toBeNull();
      expect(container.textContent).toContain(
        "No drafts. Anything you type and don't send shows up here."
      );
    });
  });
});
