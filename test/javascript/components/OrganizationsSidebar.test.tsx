/**
 * With PARLETTO_SIGNUP=invite_only, "Create new organization" is
 * hidden from users the server would refuse, on desktop and in the mobile menu.
 *
 * Every member gets the organization settings link.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { OrganizationsSidebar } from "../../../app/javascript/react/components/layout/OrganizationsSidebar";

let mockUser: {
  id: number;
  name: string;
  can_create_organization?: boolean;
} | null = null;
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

const mockOrganization = { id: 1, name: "Alpha" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockOrganization,
    organizations: [mockOrganization],
    switchOrganization: jest.fn(),
  }),
}));

jest.mock(
  "../../../app/javascript/react/contexts/NotificationsContext",
  () => ({
    useNotifications: () => ({ organizationCounts: {} }),
  }),
);

// The bell's unread count (PCORE-597)
let mockInboxUnread = 0;
jest.mock("../../../app/javascript/react/lib/hooks/useInbox", () => ({
  useInbox: () => ({ notifications: [], unreadCount: mockInboxUnread }),
}));

// The phone bell's number (PCORE-757), from useActivityCount
let mockActivityTotal = 0;
jest.mock("../../../app/javascript/react/lib/hooks/useActivityCount", () => ({
  useActivityCount: () => ({ total: mockActivityTotal }),
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest
      .fn()
      .mockResolvedValue({ organization: { user_role: "member" } }),
  },
}));

(
  globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }
).IS_REACT_ACT_ENVIRONMENT = true;

describe("OrganizationsSidebar", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (
    props: React.ComponentProps<typeof OrganizationsSidebar> = {},
  ) => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <OrganizationsSidebar {...props} />
        </MemoryRouter>,
      );
    });
  };

  const openMobileMenu = async () => {
    const toggle = container.querySelector<HTMLButtonElement>(
      "[data-mobile-org-menu] button",
    )!;
    await act(async () => {
      toggle.click();
    });
  };

  const createLinks = () =>
    container.querySelectorAll('a[href="/onboarding/organizations/create"]');

  it("shows the create link on desktop and in the mobile menu when allowed", async () => {
    mockUser = { id: 1, name: "Owner", can_create_organization: true };
    await render();
    expect(
      container.querySelector('a[title="Create new organization"]'),
    ).not.toBeNull();

    await openMobileMenu();
    expect(createLinks()).toHaveLength(2);
    expect(container.textContent).toContain("Create new organization");
  });

  it("shows the create link when the payload has no flag", async () => {
    mockUser = { id: 1, name: "Someone" };
    await render();
    await openMobileMenu();
    expect(createLinks()).toHaveLength(2);
  });

  it("hides the create link on desktop and in the mobile menu when not allowed", async () => {
    mockUser = { id: 2, name: "Member", can_create_organization: false };
    await render();
    await openMobileMenu();

    // The organization list is still there, only the create entry is gone
    expect(container.textContent).toContain("Alpha");
    expect(createLinks()).toHaveLength(0);
    expect(container.textContent).not.toContain("Create new organization");
  });

  // Members open the settings too, to leave the organization
  it("links a member to the organization settings, on desktop to Membership", async () => {
    mockUser = { id: 2, name: "Member" };
    await render();

    const links = Array.from(
      container.querySelectorAll<HTMLAnchorElement>('a[title="Organization Settings"]'),
    ).map((a) => a.getAttribute("href"));
    expect(links).toEqual(
      expect.arrayContaining(["/organizations/1/settings", "/organizations/1/settings/membership"]),
    );
  });

  // The main sidebar already lists Unreads, Drafts, Threads and
  // People, so the phone menu doesn't repeat them
  it("has no Unreads, Drafts, Threads or People rows in the mobile menu", async () => {
    mockUser = { id: 2, name: "Member" };
    await render({ onMarkAllRead: jest.fn() });
    await openMobileMenu();

    const rows = Array.from(
      container.querySelectorAll("[data-mobile-org-menu] a, [data-mobile-org-menu] button"),
    ).map((row) => row.textContent?.trim());
    expect(rows).toContain("Mark all as read");
    expect(rows).toContain("Keyboard shortcuts");
    for (const name of ["Unreads", "Drafts", "Threads", "People"]) {
      expect(rows.some((row) => row?.startsWith(name))).toBe(false);
    }
    for (const page of ["unreads", "drafts", "threads", "people"]) {
      expect(
        container.querySelector(`[data-mobile-org-menu] a[href$="/${page}"]`),
      ).toBeNull();
    }
  });

  // The welcome message reopens from beside the desktop gear and the phone menu
  it("links to the welcome message on desktop and in the mobile menu only when there is one", async () => {
    mockUser = { id: 2, name: "Member" };
    await render();
    await openMobileMenu();
    expect(container.querySelector('a[href="/organizations/1?welcome=1"]')).toBeNull();

    await render({ welcomeMessage: { to: "/organizations/1?welcome=1" } });
    const desktop = container.querySelector<HTMLAnchorElement>('aside a[aria-label="Welcome message"]');
    expect(desktop?.getAttribute("href")).toBe("/organizations/1?welcome=1");
    const mobile = container.querySelector<HTMLAnchorElement>(
      '[data-mobile-org-menu] a[href="/organizations/1?welcome=1"]',
    );
    expect(mobile?.textContent).toBe("Welcome message");
  });

  // PCORE-730: your DM with yourself, beside the desktop gear and in the
  // phone menu
  it("opens Message yourself from the desktop rail and the mobile menu", async () => {
    mockUser = { id: 2, name: "Member" };
    const onMessageYourself = jest.fn();
    await render({ onMessageYourself });

    const desktop = container.querySelector<HTMLButtonElement>(
      'aside button[aria-label="Message yourself"]',
    )!;
    act(() => desktop.click());
    expect(onMessageYourself).toHaveBeenCalledTimes(1);

    await openMobileMenu();
    const mobile = Array.from(
      container.querySelectorAll<HTMLButtonElement>("[data-mobile-org-menu] button"),
    ).find((button) => button.textContent?.trim() === "Message yourself")!;
    act(() => mobile.click());
    expect(onMessageYourself).toHaveBeenCalledTimes(2);
    expect(container.querySelector("div.block[data-mobile-org-menu]")).toBeNull();
  });

  // PCORE-597: the notification inbox's bell on desktop, with the unread
  // count. PCORE-757: on a phone the top bar's bell opens Activity instead,
  // numbered with mentions, thread replies and invitations together
  it("links the rail bell to the inbox and the phone bell to Activity, each with its count", async () => {
    mockUser = { id: 2, name: "Member" };
    mockInboxUnread = 0;
    mockActivityTotal = 0;
    await render();
    const bells = () =>
      Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-inbox-bell]"));
    expect(bells().map((bell) => bell.getAttribute("href"))).toEqual([
      "/organizations/1/activity",
      "/notifications",
    ]);
    expect(container.querySelector("[data-inbox-unread-count]")).toBeNull();
    expect(bells().map((bell) => bell.getAttribute("aria-label"))).toEqual([
      "Activity",
      "Notifications",
    ]);

    mockInboxUnread = 2;
    mockActivityTotal = 7;
    await render();
    expect(
      bells().map((bell) => bell.querySelector("[data-inbox-unread-count]")?.textContent),
    ).toEqual(["7", "2"]);
    expect(bells().map((bell) => bell.getAttribute("aria-label"))).toEqual([
      "Activity, 7 unread",
      "Notifications, 2 unread",
    ]);
    mockInboxUnread = 0;
    mockActivityTotal = 0;
  });

  // PCORE-729: Set yourself as away / active, in the phone menu and the
  // desktop avatar's menu, from the one manualAway prop
  describe("manual away", () => {
    const menuItems = () =>
      Array.from(
        document.querySelectorAll<HTMLButtonElement>("[role='menu'] [role='menuitem']"),
      );

    const openAvatarMenu = async () => {
      const avatar = container.querySelector<HTMLButtonElement>(
        "aside button[aria-haspopup='menu']",
      )!;
      expect(avatar.getAttribute("aria-label")).toBe("User menu");
      await act(async () => avatar.click());
    };

    it("offers Set yourself as away while active, and toggles", async () => {
      mockUser = { id: 2, name: "Member" };
      const onToggle = jest.fn();
      await render({ manualAway: { away: false, onToggle } });

      await openMobileMenu();
      const row = container.querySelector<HTMLButtonElement>(
        "[data-mobile-org-menu] [data-manual-away-toggle]",
      )!;
      expect(row.textContent).toBe("Set yourself as away");
      await act(async () => row.click());
      expect(onToggle).toHaveBeenCalledTimes(1);
      // The menu closes
      expect(container.querySelector("[data-manual-away-toggle]")).toBeNull();

      await openAvatarMenu();
      expect(menuItems().map((item) => item.textContent)).toEqual([
        "Set yourself as away",
        "Preferences",
      ]);
      await act(async () => menuItems()[0].click());
      expect(onToggle).toHaveBeenCalledTimes(2);
      expect(document.querySelector("[role='menu']")).toBeNull();
    });

    it("offers Set yourself as active while away", async () => {
      mockUser = { id: 2, name: "Member" };
      await render({ manualAway: { away: true, onToggle: jest.fn() } });

      await openMobileMenu();
      expect(
        container.querySelector("[data-manual-away-toggle]")?.textContent,
      ).toBe("Set yourself as active");

      await openAvatarMenu();
      expect(menuItems()[0].textContent).toBe("Set yourself as active");
      await act(async () => menuItems()[0].click());
    });

    it("keeps Preferences in the avatar menu without the prop", async () => {
      mockUser = { id: 2, name: "Member" };
      await render();
      await openMobileMenu();
      expect(container.querySelector("[data-manual-away-toggle]")).toBeNull();

      await openAvatarMenu();
      expect(menuItems().map((item) => item.textContent)).toEqual(["Preferences"]);
      await act(async () => menuItems()[0].click());
    });
  });
});
