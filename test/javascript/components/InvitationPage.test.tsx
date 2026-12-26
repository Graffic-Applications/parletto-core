/**
 * @jest-environment jsdom
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { InvitationPage } from "../../../app/javascript/react/components/pages/InvitationPage";
import { invitationsService } from "../../../app/javascript/react/lib/services/invitations";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { loadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";

jest.mock("../../../app/javascript/react/lib/services/invitations", () => ({
  invitationsService: { show: jest.fn(), accept: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: null }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = invitationsService as unknown as Record<string, jest.Mock>;
const assign = loadPage as jest.Mock;
const organization = { id: 7, name: "Acme" };

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  Object.values(service).forEach((fn) => fn.mockReset());
  assign.mockReset();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

const buttonNamed = (text: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);

const links = () =>
  Array.from(container.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);

const render = async () => {
  act(() => {
    root.render(
      <MemoryRouter initialEntries={["/invitations/raw-token"]}>
        <Routes>
          <Route path="/invitations/:token" element={<InvitationPage />} />
        </Routes>
      </MemoryRouter>
    );
  });
  await flush();
};

describe("invitation page", () => {
  it("signed in as the invitee: accepts with one click and opens the organization", async () => {
    service.show.mockResolvedValue({ success: true, valid: true, already_member: false, logged_in: true, email_matches: true, organization });
    service.accept.mockResolvedValue({ success: true, redirect_url: "/organizations/7", message: "Welcome" });
    await render();

    expect(service.show).toHaveBeenCalledWith("raw-token");
    await act(async () => buttonNamed("Join Acme")!.click());

    expect(service.accept).toHaveBeenCalledWith("raw-token");
    expect(assign).toHaveBeenCalledWith("/organizations/7");
  });

  it("signed in as someone else: names both emails and offers to log out", async () => {
    service.show.mockResolvedValue({
      success: true, valid: true, already_member: false, logged_in: true, email_matches: false,
      invited_email: "ann@example.com", current_email: "bo@example.com", organization,
    });
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    (globalThis as unknown as { fetch: jest.Mock }).fetch = fetchMock;
    await render();

    expect(container.textContent).toContain("This invitation is for ann@example.com, but you're logged in as bo@example.com.");
    expect(buttonNamed("Join Acme")).toBeUndefined();

    await act(async () => buttonNamed("Log out")!.click());
    expect(fetchMock).toHaveBeenCalledWith("/logout", expect.objectContaining({ method: "POST" }));
    expect(assign).toHaveBeenCalledWith("/invitations/raw-token");
  });

  it("signed out with an account: log in first, sign-up second", async () => {
    service.show.mockResolvedValue({
      success: true, valid: true, already_member: false, logged_in: false, has_account: true,
      invited_email: "ann@example.com", organization, signup_url: "/signup?invitation_token=raw-token",
    });
    await render();

    expect(container.textContent).toContain("Log in or sign up as ann@example.com to join Acme.");
    expect(links()).toContainEqual(["Log in to accept", "/login"]);
    expect(links()).toContainEqual(["Sign up", "/signup?invitation_token=raw-token"]);
  });

  it("signed out without an account: sign-up with the invitation first", async () => {
    service.show.mockResolvedValue({
      success: true, valid: true, already_member: false, logged_in: false, has_account: false,
      invited_email: "ann@example.com", organization, signup_url: "/signup?invitation_token=raw-token",
    });
    await render();

    expect(links()).toContainEqual(["Sign up to accept", "/signup?invitation_token=raw-token"]);
    expect(links()).toContainEqual(["Log in", "/login"]);
  });

  it("a member lands in the organization", async () => {
    service.show.mockResolvedValue({ success: true, valid: true, already_member: true, organization, redirect_url: "/organizations/7" });
    await render();

    expect(assign).toHaveBeenCalledWith("/organizations/7");
  });

  it("an invalid invitation says it is no longer valid", async () => {
    service.show.mockRejectedValue(new ApiError("This invitation is no longer valid", 404, { errors: ["This invitation is no longer valid"] }));
    await render();

    expect(container.textContent).toContain("This invitation is no longer valid");
  });

  it("a seat policy's refusal stays above the Join button, dismissible", async () => {
    const reason = "This organization has no free seats. The owner can add seats on parletto.com.";
    service.show.mockResolvedValue({ success: true, valid: true, already_member: false, logged_in: true, email_matches: true, organization });
    service.accept.mockRejectedValue(new ApiError(reason, 403, { success: false, error: reason, errors: [reason], code: "membership_policy" }));
    await render();

    await act(async () => buttonNamed("Join Acme")!.click());

    const notice = container.querySelector("[data-policy-notice]")!;
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.textContent).toBe(reason);
    expect(container.querySelector("[role=alert]")).toBeNull();
    expect(buttonNamed("Join Acme")!.disabled).toBe(false);

    act(() => (notice.querySelector("button[aria-label=Dismiss]") as HTMLButtonElement).click());
    expect(container.querySelector("[data-policy-notice]")).toBeNull();
  });
});
