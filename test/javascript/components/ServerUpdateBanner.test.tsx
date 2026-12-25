/**
 * "Parletto X is available" at the top of organization settings (PCORE-715):
 * only for server admins with update_available from the server, linking to
 * the upgrade guide and the release notes. Closed, it stays closed for that
 * release and comes back for a later one.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsLayout } from "../../../app/javascript/react/components/layout/OrganizationSettingsLayout";
import { DISMISSED_RELEASE_KEY } from "../../../app/javascript/react/components/layout/ServerUpdateBanner";

const mockOrganization: { current: Record<string, unknown> } = { current: {} };

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: mockOrganization.current }),
}));

jest.mock("../../../app/javascript/react/lib/utils/nativeShell", () => ({
  inNativeShell: () => false,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const update = (version = "0.2.0") => ({
  version,
  release_url: `https://github.com/Graffic-Applications/parletto-core/releases/tag/v${version}`,
  upgrade_url: "https://parletto.com/docs/self-hosting/upgrading/",
});

describe("ServerUpdateBanner in organization settings", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (organization: Record<string, unknown>) => {
    mockOrganization.current = { id: 7, user_role: "owner", ...organization };
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/health"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/*"
              element={<OrganizationSettingsLayout>{null}</OrganizationSettingsLayout>}
            />
          </Routes>
        </MemoryRouter>
      );
    });
  };

  const banner = () => container.querySelector('[role="status"]');
  const link = (label: string) =>
    Array.from(container.querySelectorAll("a")).find((a) => a.textContent?.trim() === label);

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows a server admin the new version with the upgrade guide and release notes", async () => {
    await render({ server_admin: true, update_available: update() });
    expect(banner()?.textContent).toContain("Parletto 0.2.0 is available");
    expect(link("How to upgrade")?.getAttribute("href")).toBe("https://parletto.com/docs/self-hosting/upgrading/");
    expect(link("Release notes")?.getAttribute("href")).toBe(
      "https://github.com/Graffic-Applications/parletto-core/releases/tag/v0.2.0"
    );
  });

  it("shows nothing without an update, or to anyone but a server admin", async () => {
    await render({ server_admin: true, update_available: null });
    expect(banner()).toBeNull();
    await render({ server_admin: false, update_available: update() });
    expect(banner()).toBeNull();
    await render({ user_role: "member", update_available: update() });
    expect(banner()).toBeNull();
  });

  it("stays closed for that release and comes back for a later one", async () => {
    await render({ server_admin: true, update_available: update() });
    const close = container.querySelector('button[aria-label="Dismiss update notice"]') as HTMLButtonElement;
    await act(async () => close.click());
    expect(banner()).toBeNull();
    expect(window.localStorage.getItem(DISMISSED_RELEASE_KEY)).toBe("0.2.0");

    act(() => root.unmount());
    root = createRoot(container);
    await render({ server_admin: true, update_available: update() });
    expect(banner()).toBeNull();

    await render({ server_admin: true, update_available: update("0.2.1") });
    expect(banner()?.textContent).toContain("Parletto 0.2.1 is available");
  });
});
