/**
 * GH #8: the login, sign-up, forgot and reset password pages share
 * AuthLayout. The redesign must keep every field, link and submit flow intact.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { LoginPage } from "../../../app/javascript/react/components/pages/LoginPage";
import { SignUpPage } from "../../../app/javascript/react/components/pages/SignUpPage";
import { ForgotPasswordPage } from "../../../app/javascript/react/components/pages/ForgotPasswordPage";
import { ResetPasswordPage } from "../../../app/javascript/react/components/pages/ResetPasswordPage";
import api from "../../../app/javascript/react/lib/api";
import { toast } from "sonner";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/api", () => ({
  __esModule: true,
  default: { postFormWithRedirect: jest.fn() },
}));

const mockRefreshUser = jest.fn().mockResolvedValue(undefined);
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ refreshUser: mockRefreshUser }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CurrentPath = () => {
  const location = useLocation();
  return <div data-testid="current-path">{location.pathname}</div>;
};

describe("auth pages", () => {
  let container: HTMLDivElement;
  let root: Root;
  const fetchMock = jest.fn();

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    mockRefreshUser.mockClear();
    (api.postFormWithRedirect as jest.Mock).mockReset();
    fetchMock.mockReset();
    global.fetch = fetchMock;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async (path: string) => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/signup" element={<SignUpPage />} />
            <Route path="/passwords/new" element={<ForgotPasswordPage />} />
            <Route path="/passwords/:token/edit" element={<ResetPasswordPage />} />
            <Route path="*" element={<CurrentPath />} />
          </Routes>
        </MemoryRouter>,
      );
    });
  };

  const fill = async (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const submit = async () => {
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
      // LoginPage yields a macrotask (queued after the request resolves) before refreshing the user
      for (let i = 0; i < 2; i++) await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const fieldNames = () =>
    Array.from(container.querySelectorAll("input")).map((i) => i.getAttribute("name"));

  const heading = () => container.querySelector("h1")?.textContent;
  const linkHrefs = () =>
    Array.from(container.querySelectorAll("a")).map((a) => a.getAttribute("href"));
  const submitButton = () => container.querySelector<HTMLButtonElement>('button[type="submit"]');
  const path = () => container.querySelector('[data-testid="current-path"]')?.textContent;
  const sentForm = (): FormData => (api.postFormWithRedirect as jest.Mock).mock.calls[0][1];

  describe("LoginPage", () => {
    it("renders the login form inside the shared layout", async () => {
      await render("/login");

      expect(heading()).toBe("Login to Parletto");
      expect(container.querySelector('[data-testid="auth-brand-panel"]')).not.toBeNull();
      expect(fieldNames()).toEqual(["session[email]", "session[password]"]);
      expect(submitButton()?.textContent).toBe("Login");
      expect(linkHrefs()).toEqual(expect.arrayContaining(["/passwords/new", "/signup"]));
      expect(linkHrefs()).not.toContain("parletto-shell://change-server");
    });

    it("offers a way back to the server picker inside the mobile app", async () => {
      const userAgent = jest
        .spyOn(navigator, "userAgent", "get")
        .mockReturnValue("Mozilla/5.0 (iPhone) Mobile/15E148 ParlettoApp/0.1");
      try {
        await render("/login");
      } finally {
        userAgent.mockRestore();
      }

      expect(linkHrefs()).toContain("parletto-shell://change-server");
    });

    it("posts the credentials and opens the redirect target", async () => {
      (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
        response: { ok: true, status: 200 },
        redirectUrl: "/organizations/1",
      });
      await render("/login");
      await fill("#email", "  alice@example.com ");
      await fill("#password", "password123");
      await submit();

      expect(api.postFormWithRedirect).toHaveBeenCalledWith(
        "/login",
        expect.any(FormData),
        expect.anything(),
      );
      expect(sentForm().get("session[email]")).toBe("alice@example.com");
      expect(sentForm().get("session[password]")).toBe("password123");
      expect(mockRefreshUser).toHaveBeenCalled();
      expect(path()).toBe("/organizations/1");
    });

    it("shows an error when the server bounces back to the login page", async () => {
      (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
        response: { ok: false, status: 302 },
        redirectUrl: "/login",
      });
      await render("/login");
      await fill("#email", "alice@example.com");
      await fill("#password", "wrong");
      await submit();

      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        "Try another email address or password.",
      );
      expect(heading()).toBe("Login to Parletto");
    });
  });

  describe("SignUpPage", () => {
    it("renders all four fields and the login link", async () => {
      await render("/signup");

      expect(heading()).toBe("Sign up for Parletto");
      expect(fieldNames()).toEqual([
        "user[name]",
        "user[email]",
        "user[password]",
        "user[password_confirmation]",
      ]);
      expect(submitButton()?.textContent).toBe("Sign up");
      expect(linkHrefs()).toContain("/login");
      expect(container.textContent).not.toContain("signing up to join an organization");
    });

    describe("on a fresh install", () => {
      beforeEach(() => {
        document.body.dataset.firstRun = "true";
        // A stale value must not close the page for the first account
        document.body.dataset.signupInviteOnly = "true";
      });

      afterEach(() => {
        delete document.body.dataset.firstRun;
        delete document.body.dataset.signupInviteOnly;
      });

      it("sets up the admin account and names the workspace", async () => {
        (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
          response: { ok: false, status: 302 },
          redirectUrl: "/organizations/1",
        });
        await render("/signup");

        expect(heading()).toBe("Set up Parletto");
        expect(fieldNames()).toEqual([
          "organization[name]",
          "user[name]",
          "user[email]",
          "user[password]",
          "user[password_confirmation]",
        ]);
        expect(submitButton()?.textContent).toBe("Create admin and workspace");
        expect(container.textContent).not.toContain("Already have an account?");

        await fill("#organization_name", " Acme ");
        await fill("#name", "Ada");
        await fill("#email", "ada@example.com");
        await fill("#password", "password123");
        await fill("#password_confirmation", "password123");
        await submit();

        expect(sentForm().get("organization[name]")).toBe("Acme");
        expect(sentForm().get("user[email]")).toBe("ada@example.com");
        expect(mockRefreshUser).toHaveBeenCalled();
        expect(path()).toBe("/organizations/1");
      });

      it("opens the dashboard the server names in its JSON answer", async () => {
        (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
          response: { ok: true, status: 200 },
          redirectUrl: "/organizations/1/home",
        });
        await render("/signup");
        await fill("#organization_name", "Acme");
        await fill("#name", "Ada");
        await fill("#email", "ada@example.com");
        await fill("#password", "password123");
        await fill("#password_confirmation", "password123");
        await submit();

        expect(path()).toBe("/organizations/1/home");
      });
    });

    it("explains invitations and sends the invitation token", async () => {
      (api.postFormWithRedirect as jest.Mock).mockResolvedValue({
        response: { ok: false, status: 303 },
        redirectUrl: "/onboarding/organizations/create",
      });
      await render("/signup?invitation_token=tok123");

      expect(container.textContent).toContain("signing up to join an organization");

      await fill("#name", " Pat ");
      await fill("#email", "pat@example.com");
      await fill("#password", "password123");
      await fill("#password_confirmation", "password123");
      await submit();

      expect(api.postFormWithRedirect).toHaveBeenCalledWith("/users", expect.any(FormData));
      const form = sentForm();
      expect(form.get("user[name]")).toBe("Pat");
      expect(form.get("user[email]")).toBe("pat@example.com");
      expect(form.get("user[password]")).toBe("password123");
      expect(form.get("user[password_confirmation]")).toBe("password123");
      expect(form.get("invitation_token")).toBe("tok123");
      expect(path()).toBe("/onboarding/organizations/create");
    });

    describe.each([
      ["open", "false"],
      ["invite_only", "true"],
    ])("from a pending invitation link (%s)", (_mode, inviteOnly) => {
      const mismatch =
        "This invitation is for dan@example.com and only works with that address. Sign up with it to join Acme.";

      beforeEach(() => {
        document.body.dataset.signupInviteOnly = inviteOnly;
        document.body.dataset.signupInvitationEmail = "dan@example.com";
        document.body.dataset.signupInvitationOrganization = "Acme";
      });

      afterEach(() => {
        delete document.body.dataset.signupInviteOnly;
        delete document.body.dataset.signupInvitationEmail;
        delete document.body.dataset.signupInvitationOrganization;
      });

      const emailInput = () => container.querySelector<HTMLInputElement>("#email")!;

      it("prefills the invited email and names the organization", async () => {
        await render("/signup?invitation_token=tok123");

        expect(emailInput().value).toBe("dan@example.com");
        expect(container.textContent).toContain("You're signing up to join Acme.");
        expect(container.textContent).not.toContain(mismatch);
      });

      it("says the invitation only works for its email when another is typed", async () => {
        await render("/signup?invitation_token=tok123");

        await fill("#email", "dan.smith@example.com");
        expect(container.querySelector("#email-error")?.textContent).toBe(mismatch);
        expect(emailInput().getAttribute("aria-invalid")).toBe("true");

        await fill("#email", " DAN@example.com ");
        expect(container.textContent).not.toContain(mismatch);
      });

      it("ignores invitation details without an invitation token", async () => {
        await render("/signup");

        expect(container.textContent).not.toContain("signing up to join");
        if (inviteOnly === "false") {
          expect(emailInput().value).toBe("");
        }
      });
    });

    describe("when the server only accepts invited sign-ups", () => {
      beforeEach(() => {
        document.body.dataset.signupInviteOnly = "true";
      });

      afterEach(() => {
        delete document.body.dataset.signupInviteOnly;
      });

      it("says sign-up is by invitation and shows no form", async () => {
        await render("/signup");

        expect(container.textContent).toContain("Sign-up on this server is by invitation only");
        expect(container.querySelector("form")).toBeNull();
        expect(linkHrefs()).toContain("/login");
      });

      it("shows the form for someone opening an invitation link", async () => {
        await render("/signup?invitation_token=tok123");

        expect(container.textContent).not.toContain("by invitation only");
        expect(container.textContent).toContain("signing up to join an organization");
        expect(fieldNames()).toHaveLength(4);
      });
    });

    it("shows the form without an invitation when sign-up is open", async () => {
      document.body.dataset.signupInviteOnly = "false";
      await render("/signup");
      delete document.body.dataset.signupInviteOnly;

      expect(container.textContent).not.toContain("by invitation only");
      expect(container.querySelector("form")).not.toBeNull();
    });
  });

  describe("ForgotPasswordPage", () => {
    it("sends reset instructions and shows the confirmation", async () => {
      fetchMock.mockResolvedValue({ ok: true });
      await render("/passwords/new");

      expect(heading()).toBe("Forgot your password?");
      expect(fieldNames()).toEqual(["email_address"]);
      expect(linkHrefs()).toContain("/login");

      await fill("#email_address", "alice@example.com ");
      await submit();

      expect(fetchMock).toHaveBeenCalledWith("/passwords", expect.objectContaining({ method: "POST" }));
      expect((fetchMock.mock.calls[0][1].body as FormData).get("email_address")).toBe(
        "alice@example.com",
      );
      expect(heading()).toBe("Check your inbox");
      expect(container.textContent).toContain("If an account uses that email address");
      const loginLinks = Array.from(container.querySelectorAll('a[href="/login"]'));
      expect(loginLinks.map((a) => a.textContent)).toContain("Back to Login");
    });

    it("shows an error when the request fails", async () => {
      fetchMock.mockResolvedValue({ ok: false });
      await render("/passwords/new");
      await fill("#email_address", "alice@example.com");
      await submit();

      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        "Failed to send reset instructions. Please try again.",
      );
    });

    it("shows the server's reason, such as email not being configured", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        json: async () => ({
          success: false,
          errors: ["Email is not configured on this server."],
        }),
      });
      await render("/passwords/new");
      await fill("#email_address", "alice@example.com");
      await submit();

      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        "Email is not configured on this server.",
      );
    });

    describe("on a server without email", () => {
      beforeEach(() => {
        document.body.dataset.mailNotConfigured = "true";
      });

      afterEach(() => {
        delete document.body.dataset.mailNotConfigured;
      });

      it("says so up front instead of asking for an email address", async () => {
        await render("/passwords/new");

        expect(heading()).toBe("Forgot your password?");
        expect(container.querySelector("form")).toBeNull();
        expect(container.querySelector('[role="status"]')?.textContent).toContain(
          "Ask the person who runs this server to reset your password.",
        );
        expect(linkHrefs()).toContain("/login");
      });
    });
  });

  describe("ResetPasswordPage", () => {
    it("saves the new password and returns to login", async () => {
      fetchMock.mockResolvedValue({
        ok: true,
        json: async () => ({ redirect_url: "/login" }),
      });
      await render("/passwords/abc/edit");

      expect(heading()).toBe("Update your password");
      expect(fieldNames()).toEqual(["password", "password_confirmation"]);

      await fill("#password", "newpassword456");
      await fill("#password_confirmation", "newpassword456");
      await submit();

      expect(fetchMock).toHaveBeenCalledWith("/passwords/abc", expect.objectContaining({ method: "PUT" }));
      const body = fetchMock.mock.calls[0][1].body as FormData;
      expect(body.get("password")).toBe("newpassword456");
      expect(body.get("password_confirmation")).toBe("newpassword456");
      expect(heading()).toBe("Login to Parletto");
      expect(toast.success).toHaveBeenCalledWith(
        "Password changed. Log in with your new password.",
      );
    });

    it("shows server validation errors", async () => {
      fetchMock.mockResolvedValue({
        ok: false,
        json: async () => ({ errors: ["Passwords did not match."] }),
      });
      await render("/passwords/abc/edit");
      await fill("#password", "a");
      await fill("#password_confirmation", "b");
      await submit();

      expect(container.querySelector('[role="alert"]')?.textContent).toBe(
        "Passwords did not match.",
      );
    });
  });
});
