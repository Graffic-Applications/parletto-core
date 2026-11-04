/**
 * PCORE-276: Settings → Details → "Require two-factor sign-in for all
 * members". The checkbox saves right away; it can't be turned on by an admin
 * without two-factor sign-in of their own.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { TwoFactorRequirementSection } from "../../../app/javascript/react/components/forms/TwoFactorRequirementSection";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { useAuth } from "../../../app/javascript/react/contexts/AuthContext";
import { toast } from "sonner";

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { updateRequireTwoFactor: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: jest.fn(),
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const updateMock = organizationsService.updateRequireTwoFactor as jest.Mock;
const useAuthMock = useAuth as jest.Mock;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("TwoFactorRequirementSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthMock.mockReturnValue({ user: { id: 1, two_factor_enabled: true } });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  const render = async (initialRequired = false) => {
    await act(async () => {
      root.render(
        <MemoryRouter>
          <TwoFactorRequirementSection organizationId={7} initialRequired={initialRequired} />
        </MemoryRouter>
      );
    });
    await flush();
  };

  const checkbox = () => container.querySelector("input[type=checkbox]") as HTMLInputElement;

  const linkNamed = (text: string) =>
    Array.from(container.querySelectorAll("a")).find((a) => a.textContent === text) as HTMLAnchorElement;

  const click = async () => {
    await act(async () => {
      checkbox().click();
    });
    await flush();
  };

  it("labels the checkbox and starts from the saved setting", async () => {
    await render(true);

    expect(container.textContent).toContain("Require two-factor sign-in for all members");
    expect(checkbox().checked).toBe(true);
    expect(checkbox().disabled).toBe(false);
  });

  it("saves on and off right away", async () => {
    updateMock.mockResolvedValueOnce({ success: true, organization: { id: 7, require_two_factor: true } });
    await render();

    await click();
    expect(updateMock).toHaveBeenCalledWith(7, true);
    expect(checkbox().checked).toBe(true);
    expect(toast.success).toHaveBeenCalledWith("Two-factor sign-in is now required");

    updateMock.mockResolvedValueOnce({ success: true, organization: { id: 7, require_two_factor: false } });
    await click();
    expect(updateMock).toHaveBeenLastCalledWith(7, false);
    expect(checkbox().checked).toBe(false);
  });

  it("can't be turned on without the admin's own two-factor sign-in", async () => {
    useAuthMock.mockReturnValue({ user: { id: 1, two_factor_enabled: false } });
    await render();

    expect(checkbox().disabled).toBe(true);
    expect(container.textContent).toContain("Turn on two-factor sign-in for your own account first");
    const link = linkNamed("Settings → About Me");
    expect(link.getAttribute("href")).toBe("/user/settings/about");
  });

  it("links to the members without two-factor sign-in (PCORE-288)", async () => {
    await render();

    const link = linkNamed("See who has not set it up yet");
    expect(link.getAttribute("href")).toBe("/organizations/7/settings/members?filter=without-two-factor");
  });

  it("shows the server's error and keeps the setting when saving fails", async () => {
    updateMock.mockRejectedValueOnce(new Error("Turn on two-factor sign-in for your own account first"));
    await render();

    await click();
    expect(toast.error).toHaveBeenCalledWith("Turn on two-factor sign-in for your own account first");
    expect(checkbox().checked).toBe(false);
  });
});
