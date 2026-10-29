/**
 * PCORE-202: the settings sidebar footer shows Parletto::VERSION, which the
 * React layout renders on <body> as data-parletto-version. PCORE-236: Logout
 * removes the user's drafts from this browser.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserSettingsPage } from "../../../app/javascript/react/components/pages/UserSettingsPage";
import { writeDraft } from "../../../app/javascript/react/lib/utils/drafts";

jest.mock("../../../app/javascript/react/components/forms/UserSettingsForm", () => ({
  UserSettingsForm: () => null,
}));
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 5, name: "Ada" } }),
}));
jest.mock("../../../app/javascript/react/lib/utils/csrf", () => ({
  getCSRFToken: () => "token",
}));
jest.mock("../../../app/javascript/react/components/pages/UserSettingsNotificationsPage", () => ({
  UserSettingsNotificationsPage: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("UserSettingsPage version footer", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete document.body.dataset.parlettoVersion;
  });

  const render = () =>
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/user/settings/about"]}>
          <UserSettingsPage />
        </MemoryRouter>,
      );
    });

  it("shows the version from the body under Logout", () => {
    document.body.dataset.parlettoVersion = "0.1.2";
    render();

    expect(container.textContent).toContain("Logout");
    expect(container.textContent).toContain("Parletto v0.1.2");
  });

  it("shows no version line when the body has none", () => {
    render();

    expect(container.textContent).toContain("Logout");
    expect(container.textContent).not.toContain("Parletto v");
  });

  it("removes the user's drafts on Logout and keeps other users'", async () => {
    const fetchMock = jest.fn().mockResolvedValue({ ok: true });
    const originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    window.localStorage.clear();
    writeDraft("draft:5:1:channel:7", "<div>Mine</div>");
    writeDraft("draft:5:2:thread:30", "<div>Mine too</div>", 8);
    writeDraft("draft:6:1:channel:7", "<div>Theirs</div>");
    render();

    const logout = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent === "Logout",
    )!;
    await act(async () => logout.click());

    expect(window.localStorage.getItem("draft:5:1:channel:7")).toBeNull();
    expect(window.localStorage.getItem("draft:5:2:thread:30")).toBeNull();
    expect(window.localStorage.getItem("draft:6:1:channel:7")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith("/logout", expect.anything());
    globalThis.fetch = originalFetch;
    window.localStorage.clear();
  });
});
