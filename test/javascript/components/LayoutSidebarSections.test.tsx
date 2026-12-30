/**
 * The user's own sidebar sections. "New section" in the Channels
 * header menu adds one; a row's "Move to section..." files the channel or DM
 * there and "Remove from section" puts it back. Sections collapse, rename,
 * reorder and delete from their own menu.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Layout } from "../../../app/javascript/react/components/layout/Layout";
import { NotificationsProvider } from "../../../app/javascript/react/contexts/NotificationsContext";
import { getConsumer } from "../../../app/javascript/react/lib/actioncable";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { sidebarSectionsService } from "../../../app/javascript/react/lib/services/sidebarSections";
import { CustomSidebarSection } from "../../../app/javascript/react/types";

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
    setSidebarSection: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/sidebarSections", () => ({
  sidebarSectionsService: {
    list: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    destroy: jest.fn(),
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

// Each test renders the whole Layout: ~150 ms alone, but when this file starts
// while every jest worker is booting the first tests took 2.5 s and once went
// over the 5 s default. testTimeout in jest.config.js covers it.

const service = channelsService as jest.Mocked<typeof channelsService>;
const sectionsService = sidebarSectionsService as jest.Mocked<typeof sidebarSectionsService>;

describe("Custom sidebar sections", () => {
  let container: HTMLDivElement;
  let root: Root;
  const create = jest.fn();
  // What the server remembers
  let sections: CustomSidebarSection[];
  let placement: Record<number, number | null>;
  let starred: Set<number>;

  beforeEach(() => {
    create.mockReset().mockReturnValue({ unsubscribe: jest.fn(), perform: jest.fn() });
    (getConsumer as jest.Mock).mockReturnValue({ subscriptions: { create } });
    sections = [];
    placement = {};
    starred = new Set();
    const channel = (id: number, name: string, kind: string, extra = {}) => ({
      id, name, kind, starred: starred.has(id), sidebar_section_id: placement[id] ?? null, ...extra,
    });
    service.list.mockImplementation(async () => ({
      channels: [channel(11, "general", "public_channel"), channel(12, "random", "public_channel")],
    }) as Awaited<ReturnType<typeof channelsService.list>>);
    service.directMessages.mockImplementation(async () => ({
      channels: [channel(21, "Grace", "direct_message", { dm_user_ids: [2] })],
    }) as Awaited<ReturnType<typeof channelsService.directMessages>>);
    service.star.mockReset();
    service.setSidebarSection.mockReset().mockImplementation(async (id, sectionId) => {
      placement[id] = sectionId;
      if (sectionId !== null) starred.delete(id);
      return { success: true, sidebar_section_id: sectionId, starred: starred.has(id) };
    });
    sectionsService.list.mockReset().mockImplementation(async () => ({ sidebar_sections: [...sections] }));
    sectionsService.create.mockReset().mockImplementation(async (name) => {
      const section = { id: 100 + sections.length, name, position: sections.length, collapsed: false };
      sections.push(section);
      return { sidebar_section: section };
    });
    sectionsService.update.mockReset().mockImplementation(async (id, { position, ...data }) => {
      const section = sections.find((s) => s.id === id)!;
      Object.assign(section, data);
      if (position !== undefined) {
        sections = sections.filter((s) => s !== section);
        sections.splice(position, 0, section);
        sections.forEach((s, i) => (s.position = i));
      }
      return { sidebar_section: { ...section } };
    });
    sectionsService.destroy.mockReset().mockImplementation(async (id) => {
      sections = sections.filter((s) => s.id !== id);
      for (const key of Object.keys(placement)) {
        if (placement[Number(key)] === id) placement[Number(key)] = null;
      }
      return { success: true };
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 0)));

  const render = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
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
    await settle();
  };

  const notificationsCallbacks = () =>
    create.mock.calls.find(([params]) => params.channel === "NotificationsChannel")[1];

  const receive = (data: Record<string, unknown>) => {
    act(() => notificationsCallbacks().received(data));
  };

  // The section headings in order, and the rows under each
  const listed = () =>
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
  const customSection = (name: string) =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-custom-sidebar-section]")).find(
      (section) => section.querySelector(".uppercase")?.textContent === name
    )!;

  const row = (name: string) =>
    Array.from(container.querySelectorAll<HTMLAnchorElement>("nav a")).find((link) =>
      link.textContent?.startsWith(name)
    )!;

  const menuItem = (label: string) =>
    Array.from(
      document.querySelectorAll<HTMLButtonElement>("[data-sidebar-row-menu] [role='menuitem']")
    ).find((b) => b.textContent === label)!;

  const choose = async (rowName: string, item: string) => {
    act(() => {
      row(rowName).dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 120 })
      );
    });
    expect(menuItem(item)).toBeDefined();
    await act(async () => menuItem(item).click());
    await settle();
  };

  const button = (label: string, root: ParentNode = document) =>
    Array.from(root.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.getAttribute("aria-label") === label || b.textContent?.trim() === label
    )!;

  const type = (input: HTMLInputElement, value: string) => {
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const newSection = async (name: string) => {
    act(() => button("Channel options").click());
    await act(async () => menuItem("New section").click());
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(dialog.textContent).toContain("New section");
    type(dialog.querySelector<HTMLInputElement>("#sidebar_section_name")!, name);
    await act(async () => button("Create", dialog).click());
    await settle();
  };

  it("New section in the Channels header menu adds an empty section above Channels", async () => {
    await render();

    await newSection("Projects");

    expect(sectionsService.create).toHaveBeenCalledWith("Projects");
    expect(document.querySelector("[role='dialog']")).toBeNull();
    expect(headings()).toEqual(["Activity", "Projects", "Channels", "Direct messages"]);
    expect(customSection("Projects").textContent).toContain("Move to section...");
  });

  it("Move to section... files a channel and a DM there, and Remove from section puts them back", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    await render();
    receive({ type: "unread_counts", counts: { 11: 0, 12: 4, 21: 0 }, organization_counts: { 7: 4 }, mention_counts: { 11: 0, 12: 4 } });

    await choose("random", "Move to section...");
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(dialog.textContent).toContain("Move random to a section");
    await act(async () => button("Projects", dialog).click());
    await settle();
    await choose("Grace", "Move to section...");
    await act(async () => button("Projects", document.querySelector<HTMLElement>("[role='dialog']")!).click());
    await settle();

    expect(service.setSidebarSection).toHaveBeenCalledWith(12, 1);
    expect(service.setSidebarSection).toHaveBeenCalledWith(21, 1);
    expect(listed()["Projects"]).toEqual(["random", "Grace"]);
    expect(listed()["Channels"]).toEqual(["general"]);
    expect(listed()["Direct messages"]).toBeUndefined();
    // The unread badge comes along
    expect(row("random").textContent).toMatch(/4\s*mentions/);

    await choose("random", "Remove from section");

    expect(service.setSidebarSection).toHaveBeenLastCalledWith(12, null);
    expect(listed()["Projects"]).toEqual(["Grace"]);
    expect(listed()["Channels"]).toEqual(["general", "random"]);
  });

  it("creates a section from the move dialog and files the channel in it", async () => {
    await render();

    await choose("general", "Move to section...");
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    type(dialog.querySelector<HTMLInputElement>("#move_to_new_section_name")!, "Ops");
    await act(async () => button("Create and move", dialog).click());
    await settle();

    expect(service.setSidebarSection).toHaveBeenCalledWith(11, 100);
    expect(listed()["Ops"]).toEqual(["general"]);
  });

  it("collapses a section, showing its unread on the header, and saves it", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    placement = { 12: 1 };
    await render();
    receive({ type: "unread_counts", counts: { 11: 0, 12: 4, 21: 0 }, organization_counts: { 7: 4 }, mention_counts: { 11: 0, 12: 4 } });

    const toggle = customSection("Projects").querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    await act(async () => toggle.click());
    await settle();

    expect(sectionsService.update).toHaveBeenCalledWith(1, { collapsed: true });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(row("random")).toBeUndefined();
    expect(toggle.textContent).toMatch(/Projects\s*4\s*mentions and direct messages/);

    await act(async () => toggle.click());
    await settle();
    expect(sectionsService.update).toHaveBeenLastCalledWith(1, { collapsed: false });
    expect(row("random")).toBeDefined();
  });

  it("starts collapsed when saved collapsed", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: true }];
    placement = { 12: 1 };
    await render();

    expect(row("random")).toBeUndefined();
    expect(headings()).toContain("Projects");
  });

  it("deleting a section puts its channels back under Channels", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    placement = { 12: 1 };
    await render();

    act(() => button("Projects section options").click());
    await act(async () => menuItem("Delete section").click());
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    expect(dialog.textContent).toContain("Delete the Projects section?");
    await act(async () => button("Delete section", dialog).click());
    await settle();

    expect(sectionsService.destroy).toHaveBeenCalledWith(1);
    expect(headings()).toEqual(["Activity", "Channels", "Direct messages"]);
    expect(listed()["Channels"]).toEqual(["general", "random"]);
  });

  it("renames and reorders sections from their menu", async () => {
    sections = [
      { id: 1, name: "Projects", position: 0, collapsed: false },
      { id: 2, name: "Later", position: 1, collapsed: false },
    ];
    await render();

    act(() => button("Later section options").click());
    expect(menuItem("Move section down")).toBeUndefined();
    await act(async () => menuItem("Move section up").click());
    await settle();
    expect(sectionsService.update).toHaveBeenCalledWith(2, { position: 0 });
    expect(headings()).toEqual(["Activity", "Later", "Projects", "Channels", "Direct messages"]);

    act(() => button("Projects section options").click());
    await act(async () => menuItem("Rename section").click());
    const dialog = document.querySelector<HTMLElement>("[role='dialog']")!;
    const input = dialog.querySelector<HTMLInputElement>("#sidebar_section_name")!;
    expect(input.value).toBe("Projects");
    type(input, "Shipped");
    await act(async () => button("Save", dialog).click());
    await settle();

    expect(sectionsService.update).toHaveBeenCalledWith(1, { name: "Shipped" });
    expect(headings()).toEqual(["Activity", "Later", "Shipped", "Channels", "Direct messages"]);
  });

  it("a starred channel stays in Starred, and filing it unstars it", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    starred = new Set([12]);
    await render();
    expect(listed()["Starred"]).toEqual(["random"]);

    await choose("random", "Move to section...");
    await act(async () => button("Projects", document.querySelector<HTMLElement>("[role='dialog']")!).click());
    await settle();

    expect(listed()["Starred"]).toBeUndefined();
    expect(listed()["Projects"]).toEqual(["random"]);
  });

  it("puts the row back when the server refuses the move", async () => {
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    service.setSidebarSection.mockRejectedValueOnce(new Error("nope"));
    await render();

    await choose("random", "Move to section...");
    await act(async () => button("Projects", document.querySelector<HTMLElement>("[role='dialog']")!).click());
    await settle();

    expect(listed()["Channels"]).toEqual(["general", "random"]);
    expect(listed()["Projects"]).toBeUndefined();
  });

  it("the arrow keys move between a menu's items", async () => {
    await render();
    act(() => {
      row("random").dispatchEvent(
        new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 120 })
      );
    });
    expect(document.activeElement?.textContent).toBe("Star");

    const press = (key: string) =>
      act(() => {
        document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    press("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Mute channel");
    press("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Move to section...");
    press("ArrowDown");
    expect(document.activeElement?.textContent).toBe("Star");
    press("End");
    expect(document.activeElement?.textContent).toBe("Move to section...");
    press("ArrowUp");
    expect(document.activeElement?.textContent).toBe("Mute channel");
  });

  it("sorts a section by recent activity from its menu, live, and keeps it per section", async () => {
    window.localStorage.clear();
    sections = [{ id: 1, name: "Projects", position: 0, collapsed: false }];
    placement = { 11: 1, 12: 1, 21: 1 };
    service.list.mockImplementation(async () => ({
      channels: [
        { id: 11, name: "general", kind: "public_channel", sidebar_section_id: 1, last_message_at: "2026-12-29T08:00:00Z" },
        { id: 12, name: "random", kind: "public_channel", sidebar_section_id: 1, last_message_at: "2026-12-29T10:00:00Z" },
      ],
    }) as Awaited<ReturnType<typeof channelsService.list>>);
    service.directMessages.mockImplementation(async () => ({
      channels: [
        { id: 21, name: "Grace", kind: "direct_message", dm_user_ids: [2], sidebar_section_id: 1, last_message_at: "2026-12-29T09:00:00Z" },
      ],
    }) as Awaited<ReturnType<typeof channelsService.directMessages>>);
    await render();
    // Channels first, A–Z
    expect(listed()["Projects"]).toEqual(["general", "random", "Grace"]);

    act(() => button("Projects section options").click());
    const sort = document.querySelector("[data-sidebar-row-menu] [role=group][aria-label=Sort]")!;
    const choice = (label: string) =>
      Array.from(sort.querySelectorAll<HTMLButtonElement>("[role=menuitemradio]")).find(
        (item) => item.textContent === label
      )!;
    expect(choice("Alphabetically").getAttribute("aria-checked")).toBe("true");
    await act(async () => choice("By recent activity").click());
    await settle();
    expect(listed()["Projects"]).toEqual(["random", "Grace", "general"]);

    // A message in general comes over the cable
    receive({ type: "new_message", organization_id: 7, channel_id: 11, message_id: 5 });
    await settle();
    expect(listed()["Projects"]).toEqual(["general", "random", "Grace"]);

    act(() => button("Projects section options").click());
    expect(
      document.querySelector("[data-sidebar-row-menu] [role=menuitemradio][aria-checked=true]")!.textContent
    ).toBe("By recent activity");
  });
});
