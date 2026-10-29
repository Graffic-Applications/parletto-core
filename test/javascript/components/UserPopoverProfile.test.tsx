/**
 * PCORE-244: the user popover shows the person's pronouns beside their name
 * and their title under it, and nothing for a blank one.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { PresenceProvider } from "../../../app/javascript/react/contexts/PresenceContext";
import { UserPopover } from "../../../app/javascript/react/components/ui/UserPopover";
import { User } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/hooks/useActionCable", () => ({
  useActionCable: () => null,
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), checkExistingDM: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", email: "me@example.com" } }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ana = (profile: Partial<User>): User => ({
  id: 2,
  name: "Ana",
  email: "ana@example.com",
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
  ...profile,
});

describe("title and pronouns in the user popover", () => {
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
  });

  const openPopover = (user: User) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            <UserPopover user={user}>
              <span>Ana</span>
            </UserPopover>
          </PresenceProvider>
        </MemoryRouter>
      );
    });
    act(() => {
      container
        .querySelector("span")!
        .parentElement!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
  };

  const byTestId = (id: string) =>
    container.querySelector(`[data-testid='${id}']`);

  it("shows the pronouns beside the name and the title under it", () => {
    openPopover(ana({ title: "Backend engineer", pronouns: "she/her" }));

    const pronouns = byTestId("user-popover-pronouns")!;
    expect(pronouns.textContent).toBe("she/her");
    // Same row as the name
    expect(pronouns.parentElement!.textContent).toContain("Ana");
    expect(byTestId("user-popover-title")!.textContent).toBe("Backend engineer");
  });

  it("shows only the one that is set", () => {
    openPopover(ana({ title: "Designer", pronouns: null }));
    expect(byTestId("user-popover-title")!.textContent).toBe("Designer");
    expect(byTestId("user-popover-pronouns")).toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    openPopover(ana({ title: null, pronouns: "they/them" }));
    expect(byTestId("user-popover-title")).toBeNull();
    expect(byTestId("user-popover-pronouns")!.textContent).toBe("they/them");
  });

  it("shows nothing for blank or missing ones", () => {
    openPopover(ana({ title: "", pronouns: undefined }));
    expect(container.textContent).toContain("Send direct message");
    expect(byTestId("user-popover-title")).toBeNull();
    expect(byTestId("user-popover-pronouns")).toBeNull();
  });
});
