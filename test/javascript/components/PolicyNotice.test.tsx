/**
 * A host policy's refusal (403, code upload_policy / membership_policy)
 * stays next to the refused control until dismissed, instead of a toast
 * that is gone on a phone before its reason is read (PCORE-722).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { PolicyNotice } from "../../../app/javascript/react/components/ui/PolicyNotice";
import { OrganizationSettingsMembersPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsMembersPage";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { getMembers: jest.fn(), inviteMember: jest.fn(), resendInvitation: jest.fn() },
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

const service = organizationsService as unknown as Record<string, jest.Mock>;
const reason = "Your plan has 10 seats, all in use. The owner can add seats on parletto.com.";
const denial = (code = "membership_policy") =>
  new ApiError(reason, 403, { success: false, error: reason, errors: [reason], code });

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.values(service).forEach((fn) => fn.mockReset());
  Object.values(toast).forEach((fn) => (fn as jest.Mock).mockReset());
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const notice = () => container.querySelector<HTMLElement>("[data-policy-notice]");
const dismiss = () =>
  act(() => notice()!.querySelector<HTMLButtonElement>("button[aria-label=Dismiss]")!.click());

describe("PolicyNotice", () => {
  it("shows the reason as given, as a status, and dismisses", () => {
    const onDismiss = jest.fn();
    act(() => root.render(<PolicyNotice reason={reason} onDismiss={onDismiss} />));

    expect(notice()!.getAttribute("role")).toBe("status");
    expect(notice()!.textContent).toBe(reason);
    dismiss();
    expect(onDismiss).toHaveBeenCalled();
  });
});

describe("members page", () => {
  const members = [{ id: 1, name: "Owner", email: "owner@example.com", photo_url: null, role: "owner", joined_at: "2026-10-01T10:00:00Z" }];

  const render = async (expired: object[] = []) => {
    service.getMembers.mockResolvedValue({ members, pending_invitations: [], expired_invitations: expired });
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/members"]}>
          <Routes>
            <Route path="/organizations/:organizationId/settings/members" element={<OrganizationSettingsMembersPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const invite = async () => {
    const input = container.querySelector<HTMLInputElement>("#email")!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, "invitee@example.com");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => container.querySelector("form")!.requestSubmit());
    await flush();
  };

  it("shows a seat policy's refusal under the invite form, not in a toast", async () => {
    await render();
    service.inviteMember.mockRejectedValue(denial());
    await invite();

    expect(notice()!.textContent).toBe(reason);
    expect(notice()!.closest("form")).toBeNull();
    expect(container.querySelector("form")!.parentElement!.contains(notice())).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(container.querySelector("[role=alert]")).toBeNull();

    dismiss();
    expect(notice()).toBeNull();
  });

  it("still toasts any other failure", async () => {
    await render();
    service.inviteMember.mockRejectedValue(new ApiError("Email is invalid", 422, { errors: ["Email is invalid"] }));
    await invite();

    expect(toast.error).toHaveBeenCalledWith("Email is invalid");
    expect(notice()).toBeNull();
  });

  it("shows a refused resend under that expired invitation", async () => {
    const expired = (id: number, email: string) => ({
      id, email, invited_by_name: "Owner", created_at: "2026-10-01T10:00:00Z", expires_at: "2026-10-08T10:00:00Z",
    });
    await render([expired(5, "ann@example.com"), expired(6, "bo@example.com")]);
    service.resendInvitation.mockRejectedValue(denial());

    const resendButtons = Array.from(container.querySelectorAll("button")).filter((b) => b.textContent === "Resend");
    await act(async () => resendButtons[1].click());
    await flush();

    expect(service.resendInvitation).toHaveBeenCalledWith(7, 6);
    expect(notice()!.textContent).toBe(reason);
    expect(notice()!.parentElement!.textContent).toContain("bo@example.com");
    expect(notice()!.parentElement!.textContent).not.toContain("ann@example.com");
    expect(toast.error).not.toHaveBeenCalled();
  });
});
