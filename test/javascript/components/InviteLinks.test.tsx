/**
 * PCORE-231: owners create shareable invite links in Members settings, copy
 * the new link (shown once: the server keeps only a digest), see each link's
 * uses and revoke it. /join/:token joins, or says the link is no longer
 * valid, and the sign-up page names the organization the link is for.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { toast } from "sonner";
import { InviteLinksSection } from "../../../app/javascript/react/components/forms/InviteLinksSection";
import { JoinLinkPage } from "../../../app/javascript/react/components/pages/JoinLinkPage";
import { SignUpPage } from "../../../app/javascript/react/components/pages/SignUpPage";
import { joinLinksService } from "../../../app/javascript/react/lib/services/joinLinks";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { loadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), warning: jest.fn(), info: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/joinLinks", () => ({
  joinLinksService: {
    list: jest.fn(),
    create: jest.fn(),
    revoke: jest.fn(),
    show: jest.fn(),
    join: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  loadPage: jest.fn(),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ refreshUser: jest.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const service = joinLinksService as unknown as Record<string, jest.Mock>;
const url = "http://localhost/join/raw-token";

const link = (overrides = {}) => ({
  id: 3,
  status: "active",
  expires_at: "2026-11-04T10:00:00Z",
  max_uses: 10,
  uses_count: 2,
  created_by_name: "Owner",
  created_at: "2026-10-28T10:00:00Z",
  ...overrides,
});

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
  delete document.body.dataset.signupJoinOrganization;
  delete document.body.dataset.signupInviteOnly;
});

const buttonNamed = (text: string) =>
  Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);

const setValue = (element: HTMLInputElement | HTMLSelectElement, value: string) => {
  const proto = element instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(element, value);
    element.dispatchEvent(new Event(element instanceof HTMLSelectElement ? "change" : "input", { bubbles: true }));
  });
};

describe("Invite links settings panel", () => {
  const writeText = jest.fn();

  beforeEach(() => {
    writeText.mockReset().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
  });

  const render = async () => {
    act(() => root.render(<InviteLinksSection />));
    await flush();
  };

  it("lists links with their uses, expiry and status", async () => {
    service.list.mockResolvedValue({
      success: true,
      join_links: [link(), link({ id: 4, max_uses: null, uses_count: 1, expires_at: null }), link({ id: 5, status: "used_up", uses_count: 10 })],
    });
    await render();

    const rows = container.querySelectorAll("[data-testid=invite-link-row]");
    expect(container.textContent).toContain("Invite links");
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("2 of 10 uses");
    expect(rows[0].textContent).toContain("Active");
    expect(rows[1].textContent).toContain("1 use");
    expect(rows[1].textContent).toContain("Never expires");
    expect(rows[2].textContent).toContain("Used up");
  });

  it("creates a link with the chosen expiry and max uses, then shows it once to copy", async () => {
    service.list.mockResolvedValue({ success: true, join_links: [] });
    await render();

    setValue(container.querySelector<HTMLSelectElement>("#invite-link-expiry")!, "never");
    setValue(container.querySelector<HTMLInputElement>("#invite-link-max-uses")!, "25");
    service.create.mockResolvedValue({ success: true, join_link: link({ url }) });
    service.list.mockResolvedValue({ success: true, join_links: [link()] });

    await act(async () => container.querySelector("form")!.requestSubmit());
    await flush();

    expect(service.create).toHaveBeenCalledWith({ expires_in: "never", max_uses: 25 });
    expect(container.querySelector<HTMLInputElement>("input[aria-label='New invite link']")!.value).toBe(url);
    expect(container.textContent).toContain("shown only once");

    await act(async () => buttonNamed("Copy invite link")!.click());
    expect(writeText).toHaveBeenCalledWith(url);
    expect(toast.success).toHaveBeenCalledWith("Invite link copied");

    act(() => buttonNamed("Done")!.click());
    expect(container.querySelector("input[aria-label='New invite link']")).toBeNull();
  });

  it("sends no max uses when the field is empty", async () => {
    service.list.mockResolvedValue({ success: true, join_links: [] });
    await render();
    service.create.mockResolvedValue({ success: true, join_link: link({ url }) });

    await act(async () => container.querySelector("form")!.requestSubmit());

    expect(service.create).toHaveBeenCalledWith({ expires_in: "7_days", max_uses: null });
  });

  it("says to copy by hand when the clipboard is unavailable", async () => {
    writeText.mockRejectedValue(new Error("insecure context"));
    service.list.mockResolvedValue({ success: true, join_links: [] });
    await render();
    service.create.mockResolvedValue({ success: true, join_link: link({ url }) });
    await act(async () => container.querySelector("form")!.requestSubmit());
    await flush();

    await act(async () => buttonNamed("Copy invite link")!.click());

    expect(container.textContent).toContain("copy it by hand");
  });

  it("revokes a link", async () => {
    service.list.mockResolvedValue({ success: true, join_links: [link()] });
    await render();
    service.revoke.mockResolvedValue({ success: true });
    service.list.mockResolvedValue({ success: true, join_links: [] });

    await act(async () => buttonNamed("Revoke")!.click());
    await flush();

    expect(service.revoke).toHaveBeenCalledWith(3);
    expect(container.querySelectorAll("[data-testid=invite-link-row]")).toHaveLength(0);
  });
});

describe("join page", () => {
  const assign = loadPage as jest.Mock;

  beforeEach(() => assign.mockReset());

  const render = async () => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/join/raw-token"]}>
          <Routes>
            <Route path="/join/:token" element={<JoinLinkPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  it("signed in: joins with one click and opens the organization", async () => {
    service.show.mockResolvedValue({ success: true, valid: true, already_member: false, logged_in: true, organization: { id: 7, name: "Acme" } });
    service.join.mockResolvedValue({ success: true, joined: true, redirect_url: "/organizations/7", message: "Welcome" });
    await render();

    expect(service.show).toHaveBeenCalledWith("raw-token");
    await act(async () => buttonNamed("Join Acme")!.click());

    expect(service.join).toHaveBeenCalledWith("raw-token");
    expect(assign).toHaveBeenCalledWith("/organizations/7");
  });

  it("signed out: offers sign-up through the link and log-in", async () => {
    service.show.mockResolvedValue({ success: true, valid: true, already_member: false, logged_in: false, organization: { id: 7, name: "Acme" }, signup_url: "/signup?join_token=raw-token" });
    await render();

    const links = Array.from(container.querySelectorAll("a")).map((a) => [a.textContent, a.getAttribute("href")]);
    expect(links).toContainEqual(["Sign up to join", "/signup?join_token=raw-token"]);
    expect(links).toContainEqual(["Log in", "/login"]);
    expect(buttonNamed("Join Acme")).toBeUndefined();
  });

  it("a member lands in the organization", async () => {
    service.show.mockResolvedValue({ success: true, valid: true, already_member: true, organization: { id: 7, name: "Acme" }, redirect_url: "/organizations/7" });
    await render();

    expect(assign).toHaveBeenCalledWith("/organizations/7");
  });

  it("an invalid link says it is no longer valid", async () => {
    service.show.mockRejectedValue(new ApiError("This invite link is no longer valid", 404, { errors: ["This invite link is no longer valid"] }));
    await render();

    expect(container.querySelector("h1")!.textContent).toBe("This invite link is no longer valid");
  });
});

describe("sign-up through an invite link", () => {
  const render = async (path: string) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path="/signup" element={<SignUpPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  it("names the organization, even when sign-up is invite only", async () => {
    document.body.dataset.signupInviteOnly = "true";
    document.body.dataset.signupJoinOrganization = "Acme";
    await render("/signup?join_token=raw-token");

    expect(container.textContent).toContain("You're signing up to join Acme");
    expect(container.querySelector("form")).not.toBeNull();
    expect(container.textContent).not.toContain("by invitation only");
  });

  it("an invalid link says so, and invite-only sign-up stays closed", async () => {
    document.body.dataset.signupInviteOnly = "true";
    await render("/signup?join_token=revoked");

    expect(container.textContent).toContain("This invite link is no longer valid");
    expect(container.querySelector("form")).toBeNull();
  });
});
