/**
 * Organization settings sidebar: Server health is listed only for server
 * admins (the organization's server_admin flag), next to Analytics.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsLayout } from "../../../app/javascript/react/components/layout/OrganizationSettingsLayout";

const mockOrganization: { current: Record<string, unknown> } = { current: {} };

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: mockOrganization.current }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("OrganizationSettingsLayout", () => {
  let container: HTMLDivElement;
  let root: Root;

  const labels = async (organization: Record<string, unknown>) => {
    mockOrganization.current = { id: 7, ...organization };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/analytics"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/*"
              element={<OrganizationSettingsLayout>{null}</OrganizationSettingsLayout>}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    return Array.from(container.querySelectorAll("a")).map((a) => a.textContent?.trim());
  };

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists Server health after Analytics for a server admin", async () => {
    const items = await labels({ user_role: "owner", server_admin: true });
    expect(items).toContain("Server health");
    expect(items.indexOf("Server health")).toBe(items.indexOf("Analytics") + 1);
    const link = Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.trim() === "Server health")!;
    expect(link.getAttribute("href")).toBe("/organizations/7/settings/health");
  });

  it("hides it from an owner who isn't a server admin, and from members", async () => {
    expect(await labels({ user_role: "owner", server_admin: false })).not.toContain("Server health");
    expect(await labels({ user_role: "owner" })).not.toContain("Server health");
    expect(await labels({ user_role: "member", server_admin: false })).not.toContain("Server health");
  });

  it("lists it for a listed admin who isn't an owner", async () => {
    const items = await labels({ user_role: "member", server_admin: true });
    expect(items).toContain("Server health");
    expect(items).not.toContain("Analytics");
  });
});
