/**
 * Settings → Details, for owners: "Show link previews" turns link previews
 * off for the whole organization (PCORE-647).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { LinkPreviewsSection, LINK_PREVIEWS_LABEL } from "../../../app/javascript/react/components/forms/LinkPreviewsSection";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { updateLinkPreviewsEnabled: jest.fn() },
}));

const mockRefreshOrganizations = jest.fn();
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOptionalOrganization: () => ({ refreshOrganizations: mockRefreshOrganizations }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const updateMock = organizationsService.updateLinkPreviewsEnabled as jest.Mock;

describe("LinkPreviewsSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    updateMock.mockReset();
    mockRefreshOrganizations.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("is labelled and checked when on, and saves turning it off", async () => {
    updateMock.mockResolvedValue({ success: true, organization: { id: 7, link_previews_enabled: false } });
    act(() => root.render(<LinkPreviewsSection organizationId={7} initialEnabled />));

    expect(container.textContent).toContain(LINK_PREVIEWS_LABEL);
    expect(LINK_PREVIEWS_LABEL).toBe("Show link previews");
    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    expect(checkbox.checked).toBe(true);

    await act(async () => {
      checkbox.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(updateMock).toHaveBeenCalledWith(7, false);
    expect(checkbox.checked).toBe(false);
    expect(mockRefreshOrganizations).toHaveBeenCalled();
  });

  it("stays as it was when saving fails", async () => {
    updateMock.mockRejectedValue(new Error("nope"));
    act(() => root.render(<LinkPreviewsSection organizationId={7} initialEnabled={false} />));
    const checkbox = container.querySelector<HTMLInputElement>("input[type='checkbox']")!;
    expect(checkbox.checked).toBe(false);

    await act(async () => {
      checkbox.click();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(updateMock).toHaveBeenCalledWith(7, true);
    expect(checkbox.checked).toBe(false);
  });
});
