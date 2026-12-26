/**
 * PCORE-619: switching organizations from a conversation or the home page
 * opens the channel or DM last opened in the other organization. Pages of
 * the whole organization open the same page there, and with nothing to
 * reopen the switch maps the path as before.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { OrganizationsSidebar } from "../../../app/javascript/react/components/layout/OrganizationsSidebar";

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Someone" } }),
}));

const mockSwitchOrganization = jest.fn();
const mockAlpha = { id: 1, name: "Alpha" };
const mockBeta = { id: 2, name: "Beta" };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: mockAlpha,
    organizations: [mockAlpha, mockBeta],
    switchOrganization: mockSwitchOrganization,
  }),
}));

jest.mock(
  "../../../app/javascript/react/contexts/NotificationsContext",
  () => ({
    useNotifications: () => ({ organizationCounts: {} }),
  }),
);

jest.mock("../../../app/javascript/react/lib/hooks/useInbox", () => ({
  useInbox: () => ({ notifications: [], unreadCount: 0 }),
}));
jest.mock("../../../app/javascript/react/lib/hooks/useActivityCount", () => ({
  useActivityCount: () => ({ total: 0 }),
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

let currentPath = "";
const LocationProbe = () => {
  currentPath = useLocation().pathname;
  return null;
};

describe("OrganizationsSidebar switching organizations", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    mockSwitchOrganization.mockReset();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const switchToBetaFrom = async (path: string) => {
    await act(async () => {
      root.render(
        <MemoryRouter key={path} initialEntries={[path]}>
          <OrganizationsSidebar />
          <LocationProbe />
        </MemoryRouter>,
      );
    });
    const beta = Array.from(
      container.querySelectorAll<HTMLButtonElement>("aside button"),
    ).find((button) => button.textContent?.trim() === "B")!;
    await act(async () => {
      beta.click();
    });
    expect(mockSwitchOrganization).toHaveBeenCalledWith(2);
    return currentPath;
  };

  it("opens the last channel or DM from a channel, a thread, the home page or a new DM", async () => {
    mockSwitchOrganization.mockResolvedValue(42);
    for (const path of [
      "/organizations/1/channels/7",
      "/organizations/1/channels/7/threads/9",
      "/organizations/1",
      "/organizations/1/home",
      "/organizations/1/dms/new",
      "/",
    ]) {
      expect(await switchToBetaFrom(path)).toBe("/organizations/2/channels/42");
    }
  });

  it("opens the same page of the other organization from an organization-wide page", async () => {
    mockSwitchOrganization.mockResolvedValue(42);
    expect(await switchToBetaFrom("/organizations/1/mentions")).toBe(
      "/organizations/2/mentions",
    );
    expect(await switchToBetaFrom("/organizations/1/settings/members")).toBe(
      "/organizations/2/settings/members",
    );
  });

  it("maps the path as before when there is nothing to reopen", async () => {
    mockSwitchOrganization.mockResolvedValue(null);
    expect(await switchToBetaFrom("/organizations/1")).toBe("/organizations/2");
    expect(await switchToBetaFrom("/organizations/1/channels/7")).toBe(
      "/organizations/2/channels/7",
    );
  });
});
