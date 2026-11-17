/**
 * "Star" in a sidebar row's menu moves the channel or DM into a
 * "Starred" section above Channels and Direct messages, with its badge, and
 * "Unstar" puts it back in its own section.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
    markAllRead: jest.fn(),
  },
}));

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

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: {
    list: jest.fn(),
    directMessages: jest.fn(),
    star: jest.fn(),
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

jest.mock("../../../app/javascript/react/lib/hooks/useUnreadIndicator", () => ({
  useUnreadIndicator: () => {},
}));

jest.mock("../../../app/javascript/react/components/search/MessageSearch", () => ({
  MessageSearch: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = channelsService as jest.Mocked<typeof channelsService>;

describe("Starred sidebar section", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();

  beforeEach(() => {
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    // The server remembers stars, so a refetch after one keeps it
    const starred = new Set<number>();
    service.list.mockImplementation(async () => ({
      channels: [
        { id: 11, name: "general", kind: "public_channel", starred: starred.has(11) },
        { id: 12, name: "random", kind: "public_channel", starred: starred.has(12) },
      ],
    }) as Awaited<ReturnType<typeof channelsService.list>>);
    service.directMessages.mockImplementation(async () => ({
      channels: [
        { id: 21, name: "Grace", kind: "direct_message", dm_user_ids: [2], starred: starred.has(21) },
      ],
    }) as Awaited<ReturnType<typeof channelsService.directMessages>>);
    service.star.mockReset().mockImplementation(async (id, star) => {
      if (star) starred.add(id);
      else starred.delete(id);
      return { success: true, starred: star };
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient()}>
          <NotificationsProvider>
            <MemoryRouter initialEntries={["/organizations/7/home"]}>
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

  // The section headings in order, and the rows under each
  const sections = () =>
    Array.from(container.querySelectorAll<HTMLElement>("nav ul")).reduce<Record<string, string[]>>(
      (all, list) => {
        const title = list.parentElement!.querySelector(".uppercase")!.textContent!;
        all[title] = Array.from(list.querySelectorAll("a")).map(
          (link) => link.textContent!.replace(/\d+\s*(unread messages?|mentions?)$/, "").trim()
        );
        return all;
      },
      {}
    );
  const headings = () =>
    Array.from(container.querySelectorAll("nav .uppercase")).map((heading) => heading.textContent);

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;

  const choose = async (rowName: string, item: string) => {
    act(() => {
      row(rowName).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 120 })
      );
    });
    const button = Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-sidebar-row-menu] [role='menuitem']")
    ).find((b) => b.textContent === item);
    expect(button).toBeDefined();
    await act(async () => button!.click());
    // Let the request and the refetch after it land
    await act(() => new Promise((resolve) => setTimeout(resolve, 0)));
  };

  it("has no Starred section until something is starred", async () => {
    await render();

    expect(headings()).toEqual(["Activity", "Channels", "Direct messages"]);
    expect(sections()["Channels"]).toEqual(["general", "random"]);
  });

  it("Star moves a channel into Starred, with its badge, and Unstar moves it back", async () => {
    await render();
    receive({ type: "unread_counts", counts: { 11: 0, 12: 4, 21: 0 }, organization_counts: { 7: 4 }, mention_counts: { 11: 0, 12: 4 } });

    await choose("random", "Star");

    expect(service.star).toHaveBeenCalledWith(12, true);
    expect(headings()).toEqual(["Activity", "Starred", "Channels", "Direct messages"]);
    expect(sections()["Starred"]).toEqual(["random"]);
    expect(sections()["Channels"]).toEqual(["general"]);
    // The unread badge comes along
    expect(row("random").textContent).toMatch(/4\s*mentions/);

    await choose("random", "Unstar");

    expect(service.star).toHaveBeenLastCalledWith(12, false);
    expect(headings()).toEqual(["Activity", "Channels", "Direct messages"]);
    expect(sections()["Channels"]).toEqual(["general", "random"]);
    expect(row("random").textContent).toMatch(/4\s*mentions/);
  });

  it("works on a DM too, channels first in Starred", async () => {
    await render();

    await choose("Grace", "Star");
    await choose("general", "Star");

    expect(service.star).toHaveBeenCalledWith(21, true);
    expect(sections()["Starred"]).toEqual(["general", "Grace"]);
    expect(sections()["Channels"]).toEqual(["random"]);
    expect(sections()["Direct messages"]).toBeUndefined();

    await choose("Grace", "Unstar");

    expect(sections()["Starred"]).toEqual(["general"]);
    expect(sections()["Direct messages"]).toEqual(["Grace"]);
  });

  it("puts the row back when the server refuses", async () => {
    await render();
    service.star.mockRejectedValueOnce(new Error("nope"));

    await choose("random", "Star");

    expect(headings()).toEqual(["Activity", "Channels", "Direct messages"]);
    expect(sections()["Channels"]).toEqual(["general", "random"]);
  });
});
