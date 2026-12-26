/**
 * As in Slack (PCORE-479): an organization's number on the rail, and
 * in the mobile menu, is its mentions (DM unreads included); any other
 * unread is a dot.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { OrganizationsSidebar } from "../../../app/javascript/react/components/layout/OrganizationsSidebar";

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Ada" } }),
}));

const mockAlpha = { id: 1, name: "Alpha" };
const mockBeta = { id: 2, name: "Beta" };
const mockGamma = { id: 3, name: "Gamma" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockAlpha,
    organizations: [mockAlpha, mockBeta, mockGamma],
    switchOrganization: jest.fn(),
  }),
}));

// Alpha: 3 unread, 1 a mention. Beta: plain unreads only. Gamma: nothing.
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({
    organizationCounts: { 1: 3, 2: 5, 3: 0 },
    organizationMentionCounts: { 1: 1, 2: 0, 3: 0 },
  }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useInbox", () => ({
  useInbox: () => ({ notifications: [], unreadCount: 0 }),
}));
jest.mock("../../../app/javascript/react/lib/hooks/useActivityCount", () => ({
  useActivityCount: () => ({ total: 0 }),
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: {
    show: jest.fn().mockResolvedValue({ organization: { user_role: "member" } }),
  },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("OrganizationsSidebar mention badges", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter>
          <OrganizationsSidebar />
        </MemoryRouter>
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("numbers an organization's mentions on the rail and dots plain unreads", () => {
    expect(container.querySelector("#badge-organization-1")?.textContent).toBe("1 mention");
    expect(container.querySelector("#dot-organization-1")).toBeNull();

    expect(container.querySelector("#badge-organization-2")).toBeNull();
    expect(container.querySelector("#dot-organization-2")?.textContent).toBe("Unread messages");

    expect(container.querySelector("#badge-organization-3")).toBeNull();
    expect(container.querySelector("#dot-organization-3")).toBeNull();
  });

  it("does the same in the mobile menu", async () => {
    await act(async () => {
      container.querySelector<HTMLButtonElement>("[data-mobile-org-menu] button")!.click();
    });
    // The menu's own toggle shows the current organization too: the
    // organization list comes after it
    const entry = (name: string) =>
      Array.from(container.querySelectorAll<HTMLButtonElement>("[data-mobile-org-menu] button"))
        .filter((button) => button.textContent!.includes(name))
        .pop()!;

    expect(entry("Alpha").textContent).toBe("AAlpha1 mention");
    expect(entry("Beta").querySelector("[data-organization-unread-dot]")).not.toBeNull();
    expect(entry("Gamma").querySelector("[data-organization-unread-dot]")).toBeNull();
    expect(entry("Gamma").textContent).toBe("GGamma");
  });
});
