/**
 * Owners see which members have two-factor sign-in on, and can
 * narrow the list to those without it. The API sends two_factor_enabled to
 * owners only; without it the page shows neither the badge nor the filter.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { OrganizationSettingsMembersPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsMembersPage";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/joinLinks", () => ({
  joinLinksService: { list: jest.fn().mockResolvedValue({ success: true, join_links: [] }) },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Owner" } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMembersMock = organizationsService.getMembers as jest.Mock;

const member = (id: number, name: string, role: string, extra: object = {}) => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  photo_url: null,
  role,
  joined_at: "2026-10-01T10:00:00Z",
  ...extra,
});

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let currentSearch = "";
const LocationProbe = () => {
  currentSearch = useLocation().search;
  return null;
};

describe("members two-factor status", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (members: object[], path = "/organizations/7/settings/members") => {
    getMembersMock.mockResolvedValue({ members, pending_invitations: [], expired_invitations: [] });
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/members"
              element={
                <>
                  <OrganizationSettingsMembersPage />
                  <LocationProbe />
                </>
              }
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const ownerView = [
    member(1, "Owner", "owner", { two_factor_enabled: true }),
    member(2, "Mia", "member", { two_factor_enabled: false }),
    member(3, "Gus", "guest", { two_factor_enabled: false }),
    member(4, "Sam", "member", { two_factor_enabled: true }),
  ];

  const names = () =>
    Array.from(container.querySelectorAll("h4")).map((h) => h.textContent);
  const badgeNames = () =>
    Array.from(container.querySelectorAll("[aria-label='Two-factor sign-in on']")).map(
      (badge) => badge.closest("div")!.querySelector("h4")!.textContent
    );
  const filter = () =>
    Array.from(container.querySelectorAll("label")).find(
      (l) => l.textContent === "Without two-factor sign-in"
    )?.querySelector("input") as HTMLInputElement | undefined;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("badges the members who have it on", async () => {
    await render(ownerView);

    expect(badgeNames()).toEqual(["Owner", "Sam"]);
    const badge = container.querySelector("[aria-label='Two-factor sign-in on']")!;
    expect(badge.getAttribute("role")).toBe("img");
    expect(badge.textContent).toBe("2FA");
  });

  it("narrows the list to members without it, and back", async () => {
    await render(ownerView);
    expect(filter()!.checked).toBe(false);
    expect(names()).toEqual(["Owner", "Mia", "Gus", "Sam"]);

    await act(async () => filter()!.click());
    expect(filter()!.checked).toBe(true);
    expect(names()).toEqual(["Mia", "Gus"]);
    expect(container.textContent).toContain("2 of 4 without two-factor sign-in.");
    expect(currentSearch).toBe("?filter=without-two-factor");

    await act(async () => filter()!.click());
    expect(names()).toEqual(["Owner", "Mia", "Gus", "Sam"]);
    expect(currentSearch).toBe("");
  });

  it("starts filtered from the link in Settings → Details", async () => {
    await render(ownerView, "/organizations/7/settings/members?filter=without-two-factor");

    expect(filter()!.checked).toBe(true);
    expect(names()).toEqual(["Mia", "Gus"]);
  });

  it("says so when everyone has it on", async () => {
    await render(
      [member(1, "Owner", "owner", { two_factor_enabled: true })],
      "/organizations/7/settings/members?filter=without-two-factor"
    );

    expect(names()).toEqual([]);
    expect(container.textContent).toContain("Everyone has two-factor sign-in on.");
  });

  it("shows no badge or filter without the field", async () => {
    await render(
      [member(1, "Owner", "owner"), member(2, "Mia", "member")],
      "/organizations/7/settings/members?filter=without-two-factor"
    );

    expect(filter()).toBeUndefined();
    expect(badgeNames()).toEqual([]);
    expect(names()).toEqual(["Owner", "Mia"]);
  });
});
