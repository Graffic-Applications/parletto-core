/**
 * PCORE-202: the settings sidebar footer shows Parletto::VERSION, which the
 * React layout renders on <body> as data-parletto-version.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { UserSettingsPage } from "../../../app/javascript/react/components/pages/UserSettingsPage";

jest.mock("../../../app/javascript/react/components/forms/UserSettingsForm", () => ({
  UserSettingsForm: () => null,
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
});
