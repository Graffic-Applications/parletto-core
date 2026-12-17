/**
 * The All unreads page lists each channel or DM with unread
 * messages, links every message to its message link, offers "Open #channel
 * for N more" past the cap, and "Mark as read" per group.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  UnreadsPage,
  UNREADS_EMPTY,
} from "../../../app/javascript/react/components/pages/UnreadsPage";
import { unreadsService } from "../../../app/javascript/react/lib/services/unreads";

jest.mock("../../../app/javascript/react/lib/services/unreads", () => ({
  unreadsService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

const mockMarkAsRead = jest.fn();
const mockReleaseUnreadHold = jest.fn();
let mockOrganizationCounts: Record<number, number> = { 7: 3 };
// Sets the badges as the context does, seen on the next render
const mockApplyUnreadCounts = jest.fn(
  (data: { organization_counts?: Record<number, number> }) => {
    if (data.organization_counts) mockOrganizationCounts = data.organization_counts;
  }
);
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({
    organizationCounts: mockOrganizationCounts,
    markAsRead: mockMarkAsRead,
    releaseUnreadHold: mockReleaseUnreadHold,
    applyUnreadCounts: mockApplyUnreadCounts,
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = unreadsService.list as jest.Mock;

const message = (
  id: number,
  excerpt: string,
  threadRootId: number | null = null,
  inThreadOnly = false
) => ({
  id,
  thread_root_id: threadRootId,
  in_thread_only: inThreadOnly,
  excerpt,
  created_at: new Date().toISOString(),
  user: { id: 2, name: "Grace" },
});

const groups = [
  {
    id: 3,
    name: "general",
    kind: "public_channel",
    starred: true,
    unread_count: 22,
    more_count: 2,
    messages: [message(31, "Hello general"), message(32, ""), message(33, "Also here", 30)],
  },
  {
    id: 5,
    name: "Grace",
    kind: "direct_message",
    starred: false,
    unread_count: 1,
    more_count: 0,
    messages: [message(51, "Hi Ada")],
  },
];

describe("UnreadsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const newClient = () =>
    new QueryClient({ defaultOptions: { queries: { retry: false } } });

  const render = async (client = newClient()) => {
    const page = () => (
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={["/organizations/7/unreads"]}>
          <UnreadsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const show = async () => {
      await act(async () => root.render(page()));
      // Lets the query settle
      await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    };
    await show();
    return show;
  };

  const sections = () =>
    Array.from(container.querySelectorAll("[data-unreads-group]"));

  beforeEach(() => {
    mockOrganizationCounts = { 7: 3 };
    mockMarkAsRead.mockClear();
    mockReleaseUnreadHold.mockClear();
    mockApplyUnreadCounts.mockClear();
    list.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists each group in the server's order with links to its messages", async () => {
    list.mockResolvedValue({ groups });
    await render();

    expect(sections().map((s) => s.querySelector("h3")?.textContent)).toEqual([
      "#general",
      "Grace",
    ]);
    const links = Array.from(
      sections()[0].querySelectorAll<HTMLAnchorElement>("li a")
    ).map((a) => a.getAttribute("href"));
    expect(links).toEqual([
      "/organizations/7/channels/3?message=31",
      "/organizations/7/channels/3?message=32",
      // A reply also sent to the channel opens in its thread
      "/organizations/7/channels/3/threads/30?message=33",
    ]);
    expect(sections()[0].textContent).toContain("Hello general");
    expect(sections()[0].textContent).toContain("(attachment)");
    expect(sections()[0].querySelector('[aria-label="Starred"]')).not.toBeNull();

    const more = Array.from(sections()[0].querySelectorAll("a")).find((a) =>
      a.textContent?.includes("more")
    );
    expect(more?.textContent).toBe("Open #general for 2 more");
    expect(more?.getAttribute("href")).toBe("/organizations/7/channels/3");
    expect(sections()[1].textContent).not.toContain("more");
  });

  it("offers Catch up while there is something unread", async () => {
    list.mockResolvedValue({ groups });
    await render();
    const catchUp = () =>
      container.querySelector("a[href='/organizations/7/catch-up']");
    expect(catchUp()?.textContent).toBe("Catch up");

    act(() => root.unmount());
    root = createRoot(container);
    list.mockResolvedValue({ groups: [] });
    mockOrganizationCounts = { 7: 0 };
    await render();
    expect(catchUp()).toBeNull();
  });

  it("Mark as read marks that channel read and drops its group", async () => {
    list.mockResolvedValue({ groups });
    await render();

    const button = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Mark Grace as read"]'
    );
    await act(async () => button?.click());
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));

    expect(mockReleaseUnreadHold).toHaveBeenCalledWith(5);
    expect(mockMarkAsRead).toHaveBeenCalledWith(5);
    expect(mockMarkAsRead).toHaveBeenCalledTimes(1);
    expect(sections().map((s) => s.getAttribute("data-unreads-group"))).toEqual(["3"]);
  });

  it("fetches again when the organization's unread count changes", async () => {
    list.mockResolvedValue({ groups });
    const rerender = await render();
    expect(list).toHaveBeenCalledTimes(1);

    await rerender();
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({ groups: [groups[1]] });
    mockOrganizationCounts = { 7: 1 };
    await rerender();

    expect(list).toHaveBeenCalledTimes(2);
    expect(sections()).toHaveLength(1);
  });

  // The badge counts a reply only in its thread
  it("labels a reply only in its thread and opens it there", async () => {
    list.mockResolvedValue({
      groups: [{ ...groups[1], messages: [message(52, "In the thread", 50, true)] }],
    });
    await render();

    const link = sections()[0].querySelector<HTMLAnchorElement>("li a");
    expect(link?.getAttribute("href")).toBe(
      "/organizations/7/channels/5/threads/50?message=52"
    );
    expect(link?.textContent).toContain("Replied in a thread");
  });

  it("keeps a group whose badge counts nothing it can list, with a link to the channel", async () => {
    list.mockResolvedValue({ groups: [{ ...groups[1], messages: [] }] });
    await render();

    expect(sections()).toHaveLength(1);
    const open = sections()[0].querySelector<HTMLAnchorElement>("a[href='/organizations/7/channels/5']:not(h3 a)");
    expect(open?.textContent).toBe("Open Grace");
    expect(container.textContent).not.toContain(UNREADS_EMPTY);
  });

  // PCORE-605: the phone's badge missed a read on the desktop, and the page
  // said there was nothing unread under it. The list brings the badges.
  it("sets the badges that come with the list, without fetching again for them", async () => {
    mockOrganizationCounts = { 7: 1 };
    const unreadCounts = {
      type: "unread_counts",
      counts: { 3: 0 },
      organization_counts: { 7: 0 },
    };
    list.mockResolvedValue({ groups: [], unread_counts: unreadCounts });
    const rerender = await render();

    expect(mockApplyUnreadCounts).toHaveBeenCalledWith(unreadCounts);
    expect(mockOrganizationCounts).toEqual({ 7: 0 });
    await rerender();
    expect(list).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain(UNREADS_EMPTY);
  });

  it("doesn't show an empty list cached from an earlier visit under a badge", async () => {
    mockOrganizationCounts = { 7: 1 };
    const client = newClient();
    client.setQueryData(["unreads", 7], { groups: [] });
    let respond: (value: unknown) => void = () => {};
    list.mockReturnValue(new Promise((resolve) => (respond = resolve)));
    await render(client);

    expect(list).toHaveBeenCalledTimes(1);
    expect(container.textContent).not.toContain(UNREADS_EMPTY);
    expect(container.textContent).toContain("Loading...");

    await act(async () => respond({ groups: [groups[1]] }));
    await act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
    expect(sections().map((s) => s.getAttribute("data-unreads-group"))).toEqual(["5"]);
  });

  it("shows the empty state without unread", async () => {
    list.mockResolvedValue({ groups: [] });
    await render();

    expect(sections()).toHaveLength(0);
    expect(container.textContent).toContain(UNREADS_EMPTY);
  });
});
