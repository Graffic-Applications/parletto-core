/**
 * PCORE-169: every member can leave an organization from its settings, after
 * confirming. Afterwards the app opens another of their organizations, or
 * onboarding when they have none left.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import OrganizationSettingsIndexPage from "../../../app/javascript/react/components/pages/OrganizationSettingsIndexPage";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { loadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { leave: jest.fn(), list: jest.fn(), switch: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({
    currentOrganization: { id: 7, name: "Acme", user_role: "member" },
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const leaveMock = organizationsService.leave as jest.Mock;
const listMock = organizationsService.list as jest.Mock;
const switchMock = organizationsService.switch as jest.Mock;
const loadPageMock = loadPage as jest.Mock;

const buttonNamed = (name: string, within: ParentNode = document.body) =>
  Array.from(within.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === name,
  );

const dialog = () => document.body.querySelector('[role="dialog"]');

describe("Leave organization", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    jest.clearAllMocks();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/membership"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/membership"
              element={<OrganizationSettingsIndexPage />}
            />
          </Routes>
        </MemoryRouter>,
      );
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const openDialog = async () => {
    await act(async () => {
      buttonNamed("Leave organization", container)!.click();
    });
  };

  const confirm = async () => {
    await act(async () => {
      buttonNamed("Leave organization", dialog()!)!.click();
    });
  };

  it("shows a Leave organization button and asks before leaving", async () => {
    expect(buttonNamed("Leave organization", container)).toBeDefined();
    expect(dialog()).toBeNull();

    await openDialog();

    expect(dialog()!.textContent).toContain("Leave Acme?");
    expect(leaveMock).not.toHaveBeenCalled();
  });

  it("Cancel closes the dialog without leaving", async () => {
    await openDialog();
    await act(async () => {
      buttonNamed("Cancel", dialog()!)!.click();
    });

    expect(leaveMock).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
  });

  it("leaves and opens another organization the user belongs to", async () => {
    leaveMock.mockResolvedValue({ success: true, message: "You've left Acme." });
    listMock.mockResolvedValue({
      organizations: [
        { id: 3, name: "Beta" },
        { id: 9, name: "Gamma" },
      ],
      current_organization_id: 9,
    });
    switchMock.mockResolvedValue({ success: true });

    await openDialog();
    await confirm();

    expect(leaveMock).toHaveBeenCalledWith(7);
    expect(toast.success).toHaveBeenCalledWith("You've left Acme.");
    expect(switchMock).toHaveBeenCalledWith(9);
    expect(loadPageMock).toHaveBeenCalledWith("/organizations/9");
  });

  it("goes to onboarding when the user has no organization left", async () => {
    leaveMock.mockResolvedValue({ success: true, message: "You've left Acme." });
    listMock.mockResolvedValue({ organizations: [], current_organization_id: null });

    await openDialog();
    await confirm();

    expect(switchMock).not.toHaveBeenCalled();
    expect(loadPageMock).toHaveBeenCalledWith("/onboarding/organizations");
  });

  it("shows why when the server refuses, and stays on the page", async () => {
    const message =
      "You are the last owner. Make someone else an owner or delete the organization first.";
    leaveMock.mockRejectedValue(new ApiError(message, 422, { errors: [message] }));

    await openDialog();
    await confirm();

    expect(toast.error).toHaveBeenCalledWith(message);
    expect(loadPageMock).not.toHaveBeenCalled();
    expect(dialog()).toBeNull();
    expect(buttonNamed("Leave organization", container)).toBeDefined();
  });
});
