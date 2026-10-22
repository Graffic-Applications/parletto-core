/**
 * PCORE-49: creating a second organization from onboarding must open the new
 * organization, not the first one in the (name-ordered) organizations list.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Routes, Route, useParams } from "react-router-dom";
import { OnboardingCreateOrganizationPage } from "../../../app/javascript/react/components/pages/OnboardingCreateOrganizationPage";
import api from "../../../app/javascript/react/lib/api";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

jest.mock("../../../app/javascript/react/lib/api", () => ({
  __esModule: true,
  default: { postFormWithRedirect: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { list: jest.fn() },
}));

const mockRefreshOrganizations = jest.fn().mockResolvedValue(undefined);
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ refreshOrganizations: mockRefreshOrganizations }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const orgA = { id: 1, name: "Alpha" };
const orgB = { id: 2, name: "Beta" };

const OrganizationPage = () => {
  const { organizationId } = useParams();
  return <div data-testid="org-page">{organizationId}</div>;
};

describe("OnboardingCreateOrganizationPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockRefreshOrganizations.mockClear();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/onboarding/organizations/create"]}>
          <Routes>
            <Route
              path="/onboarding/organizations/create"
              element={<OnboardingCreateOrganizationPage />}
            />
            <Route path="/organizations/:organizationId" element={<OrganizationPage />} />
            <Route path="*" element={<div data-testid="other-page" />} />
          </Routes>
        </MemoryRouter>,
      );
    });
  };

  const submit = async (name: string) => {
    const input = container.querySelector<HTMLInputElement>("#name")!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, name);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
  };

  it("opens the new organization even when another one sorts first", async () => {
    // Before submit the user has only A; afterwards the list is name-ordered with A first
    (organizationsService.list as jest.Mock)
      .mockResolvedValueOnce({ organizations: [orgA], current_organization_id: orgA.id })
      .mockResolvedValue({ organizations: [orgA, orgB], current_organization_id: orgB.id });
    (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
      response: { ok: true, status: 200 },
      data: { success: true, organization: orgB, redirect_url: "/channels" },
      redirectUrl: "/channels",
    });

    await render();
    await submit("Beta");

    expect(api.postFormWithRedirect).toHaveBeenCalledWith(
      "/onboarding/organizations/create",
      expect.any(FormData),
      expect.anything(),
    );
    expect(mockRefreshOrganizations).toHaveBeenCalled();
    expect(container.querySelector('[data-testid="org-page"]')?.textContent).toBe(String(orgB.id));
  });
});
