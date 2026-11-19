/**
 * GH #9: the /channels landing page is an organization dashboard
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
  dashboardService: { show: jest.fn(), dismissGetStarted: jest.fn() },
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
const dismissMock = dashboardService.dismissGetStarted as jest.Mock;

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
  get_started: null,
  welcome_message: null,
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
    dismissMock.mockReset();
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

  // PPRO-248: no pill reading 0
  it("hides the unread badge when a channel's count is zero", async () => {
    showMock.mockResolvedValue({
      ...dashboard,
      unread_channels: [{ id: 3, name: "random", kind: "public_channel", unread_count: 0 }],
      recent_threads: [{ ...dashboard.recent_threads[0], unread_count: 0 }],
    });
    await render();

    const row = container.querySelector('a[href="/organizations/7/channels/3"]');
    expect(row?.textContent).toBe("#random");
    expect(container.querySelector('[aria-label$=" unread"]')).toBeNull();
    expect(container.textContent).not.toContain("0 new");
  });

  it("shows empty states when there is nothing to show", async () => {
    showMock.mockResolvedValue({ unread_channels: [], recent_mentions: [], recent_threads: [], get_started: null });
    await render();

    expect(container.textContent).toContain("You're all caught up.");
    expect(container.textContent).toContain("No one has mentioned you yet.");
    expect(container.textContent).toContain("Threads you join will show up here.");
  });

  const getStarted = {
    invite_team: true,
    pending_invitations: 0,
    set_up_email: null,
    create_channel: false,
    send_message: false,
    notifications: false,
    organization_icon: false,
    channel_id: 9,
  };

  it("shows the Get started card with links to the open steps", async () => {
    showMock.mockResolvedValue({ ...dashboard, get_started: getStarted });
    await render();

    const card = container.querySelector('section[aria-labelledby="get-started-heading"]');
    expect(card?.querySelector("h2")?.textContent).toBe("Get started");
    expect(card?.textContent).toContain("Four quick steps to set up your organization. 1 of 4 done.");

    const step = (key: string) => card?.querySelector(`[data-step="${key}"]`);
    expect(step("invite_team")?.getAttribute("data-complete")).toBe("true");
    expect(step("invite_team")?.querySelector("a")).toBeNull();
    expect(step("invite_team")?.textContent).toContain("(done)");
    expect(step("create_channel")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/channels/new");
    expect(step("organization_icon")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/settings/details");
    expect(step("send_message")?.querySelector("a")?.getAttribute("href")).toBe("/organizations/7/channels/9");
  });

  it("hides the card when the API leaves it out", async () => {
    showMock.mockResolvedValue(dashboard);
    await render();

    expect(container.textContent).not.toContain("Get started");
  });

  it("dismisses the card", async () => {
    showMock.mockResolvedValue({ ...dashboard, get_started: getStarted });
    dismissMock.mockResolvedValue(undefined);
    await render();

    const dismiss = container.querySelector<HTMLButtonElement>('button[aria-label="Dismiss Get started"]');
    await act(async () => dismiss?.click());
    await flush();

    expect(dismissMock).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain("Get started");
    expect(container.textContent).toContain("Welcome to Acme");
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
