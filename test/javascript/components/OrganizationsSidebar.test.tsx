/**
 * PCORE-157: with PARLETTO_SIGNUP=invite_only, "Create new organization" is
 * hidden from users the server would refuse, on desktop and in the mobile menu.
 *
 * PCORE-169: every member gets the organization settings link.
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

  // PCORE-169: members open the settings too, to leave the organization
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

  // PCORE-227: phones reach the Drafts page from the menu too
  it("links to Drafts with its count in the mobile menu", async () => {
    mockUser = { id: 2, name: "Member" };
    await render({ drafts: { to: "/organizations/1/drafts", count: 2 } });
    await openMobileMenu();

    const link = container.querySelector<HTMLAnchorElement>(
      '[data-mobile-org-menu] a[href="/organizations/1/drafts"]',
    );
    expect(link?.textContent).toBe("Drafts2 drafts");
  });

  // PCORE-235: and the Unreads page, with the organization's unread count
  it("links to Unreads with its count in the mobile menu", async () => {
    mockUser = { id: 2, name: "Member" };
    await render({ unreads: { to: "/organizations/1/unreads", count: 4 } });
    await openMobileMenu();

    const link = container.querySelector<HTMLAnchorElement>(
      '[data-mobile-org-menu] a[href="/organizations/1/unreads"]',
    );
    expect(link?.textContent).toBe("Unreads4 unread");
  });

  // PCORE-234: and the Threads page, with a dot while a thread has new replies
  it("links to Threads in the mobile menu, with a dot for new replies", async () => {
    mockUser = { id: 2, name: "Member" };
    await render({ threads: { to: "/organizations/1/threads", hasNew: true } });
    await openMobileMenu();

    const link = () =>
      container.querySelector<HTMLAnchorElement>(
        '[data-mobile-org-menu] a[href="/organizations/1/threads"]',
      );
    expect(link()?.textContent).toBe("Threads (new replies)");

    await render({ threads: { to: "/organizations/1/threads", hasNew: false } });
    expect(link()?.textContent).toBe("Threads");
  });

  // PCORE-259: the welcome message reopens from beside the desktop gear and the phone menu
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
});
