/**
 * PCORE-16 (GH #9): the /channels landing page is an organization dashboard
 * with unread channels, recent mentions and recent threads widgets.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelsIndexPage } from "../../../app/javascript/react/components/pages/ChannelsIndexPage";
import { dashboardService } from "../../../app/javascript/react/lib/services/dashboard";
import type { NotificationHandler } from "../../../app/javascript/react/contexts/NotificationsContext";

jest.mock("../../../app/javascript/react/lib/services/dashboard", () => ({
  dashboardService: { show: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

let notificationHandler: NotificationHandler | undefined;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: NotificationHandler) => {
    notificationHandler = handler;
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const showMock = dashboardService.show as jest.Mock;

const dashboard = {
  unread_channels: [{ id: 3, name: "random", kind: "public_channel", unread_count: 4 }],
  recent_mentions: [
    {
      id: 11,
      created_at: new Date().toISOString(),
      thread_root_id: 20,
      channel: { id: 3, name: "random", kind: "public_channel" },
      message: { id: 21, excerpt: "ping @you", created_at: new Date().toISOString(), user: { id: 2, name: "Bea" } },
    },
  ],
  recent_threads: [
    {
      id: 30,
      reply_count: 2,
      unread_count: 1,
      last_reply_at: new Date().toISOString(),
      channel: { id: 5, name: "Bea", kind: "direct_message" },
      message: { id: 30, excerpt: "lunch?", created_at: new Date().toISOString(), user: { id: 2, name: "Bea" } },
    },
  ],
  invite_team: false,
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("ChannelsIndexPage dashboard", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <ChannelsIndexPage />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
    await flush();
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    showMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders the three widgets with links into channels and threads", async () => {
    showMock.mockResolvedValue(dashboard);
    await render();

    expect(container.textContent).toContain("Welcome to Acme");
    const hrefs = Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "/organizations/7/channels/3",
      "/organizations/7/channels/3/threads/20",
      "/organizations/7/channels/5/threads/30",
    ]);
    expect(container.querySelector('[aria-label="4 unread"]')).not.toBeNull();
    expect(container.textContent).toContain("ping @you");
    expect(container.textContent).toContain("2 replies");
    expect(container.textContent).toContain("1 new");
  });

  it("shows empty states when there is nothing to show", async () => {
    showMock.mockResolvedValue({ unread_channels: [], recent_mentions: [], recent_threads: [], invite_team: false });
    await render();

    expect(container.textContent).toContain("You're all caught up.");
    expect(container.textContent).toContain("No one has mentioned you yet.");
    expect(container.textContent).toContain("Threads you join will show up here.");
  });

  it("asks a solo owner to invite their team", async () => {
    showMock.mockResolvedValue({ ...dashboard, invite_team: true });
    await render();

    expect(container.textContent).toContain("Invite your team");
    const invite = Array.from(container.querySelectorAll("a")).find((a) => a.textContent === "Invite teammates");
    expect(invite?.getAttribute("href")).toBe("/organizations/7/settings/members");
  });

  it("hides the invite prompt when the API says not to show it", async () => {
    showMock.mockResolvedValue(dashboard);
    await render();

    expect(container.textContent).not.toContain("Invite your team");
  });

  it("refetches when a relevant notification arrives", async () => {
    showMock.mockResolvedValue(dashboard);
    await render();
    expect(showMock).toHaveBeenCalledTimes(1);

    await act(async () => notificationHandler?.({ type: "reaction_update" }));
    await flush();
    expect(showMock).toHaveBeenCalledTimes(1);

    await act(async () => notificationHandler?.({ type: "mention" }));
    await flush();
    expect(showMock).toHaveBeenCalledTimes(2);
  });
});
