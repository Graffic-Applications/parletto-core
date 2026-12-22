/**
 * Organization settings sidebar: Server health is listed only for server
 * admins (the organization's server_admin flag), next to Analytics. A
 * host's settings_links come after core's items and before Membership.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsLayout } from "../../../app/javascript/react/components/layout/OrganizationSettingsLayout";
import { inNativeShell } from "../../../app/javascript/react/lib/utils/nativeShell";

const mockOrganization: { current: Record<string, unknown> } = { current: {} };

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: mockOrganization.current }),
}));

jest.mock("../../../app/javascript/react/lib/utils/nativeShell", () => ({
  inNativeShell: jest.fn(),
}));

const nativeShellMock = inNativeShell as jest.Mock;

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("OrganizationSettingsLayout", () => {
  let container: HTMLDivElement;
  let root: Root;

  const labels = async (organization: Record<string, unknown>, path = "/organizations/7/settings/analytics") => {
    mockOrganization.current = { id: 7, ...organization };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/*"
              element={<OrganizationSettingsLayout>{null}</OrganizationSettingsLayout>}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    return Array.from(container.querySelectorAll("a")).map((a) => a.textContent?.trim());
  };

  beforeEach(() => {
    nativeShellMock.mockReset().mockReturnValue(false);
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

  const billing = { label: "Billing", path: "/organizations/7/billing", icon: "credit-card", web_only: true };
  const link = (label: string) => Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.trim() === label);

  it("lists a host's settings link after Analytics and before Membership", async () => {
    const items = await labels({ user_role: "owner", settings_links: [billing] });
    expect(items.indexOf("Billing")).toBe(items.indexOf("Analytics") + 1);
    expect(items.indexOf("Membership")).toBe(items.indexOf("Billing") + 1);
    expect(link("Billing")!.getAttribute("href")).toBe("/organizations/7/billing");
    expect(link("Billing")!.getAttribute("aria-current")).toBeNull();
  });

  it("marks it active on its page", async () => {
    await labels({ user_role: "owner", settings_links: [billing] }, "/organizations/7/billing/plans");
    expect(link("Billing")!.getAttribute("aria-current")).toBe("page");
  });

  it("adds nothing when there are no settings links", async () => {
    const without = await labels({ user_role: "owner" });
    expect(await labels({ user_role: "owner", settings_links: [] })).toEqual(without);
    expect(without[without.length - 1]).toBe("Webhooks and bots");
  });

  it("hides a web-only link in the iOS and Android apps", async () => {
    const help = { label: "Help", path: "/help", icon: "unknown", web_only: false };
    nativeShellMock.mockReturnValue(true);
    const items = await labels({ user_role: "owner", settings_links: [billing, help] });
    expect(items).not.toContain("Billing");
    expect(items).toContain("Help");
  });
});
