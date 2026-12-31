/**
 * The user popover shows the person's pronouns beside their name
 * and their title under it, and nothing for a blank one. The name is the
 * full one, with the display name under it (PCORE-981). Your own
 * opens too, with "Edit profile" instead of DM, Block and Report.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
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

// Block and Report show only where the provider is mounted
jest.mock("../../../app/javascript/react/contexts/BlockedUsersContext", () => ({
  useBlockedUsers: () => ({
    isBlocked: () => false,
    block: jest.fn(),
    unblock: jest.fn(),
  }),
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

  // A message's user: name is the shown one, full_name the full name
  it("heads it with the full name and shows the display name under it", () => {
    openPopover(ana({ name: "Annie", full_name: "Ana Lopez", display_name: "Annie" }));

    const displayName = byTestId("user-popover-display-name")!;
    expect(displayName.textContent).toBe("Display name: Annie");
    // The name row above it
    expect(displayName.previousElementSibling!.textContent).toContain("Ana Lopez");
    expect(displayName.previousElementSibling!.textContent).not.toContain("Annie");
  });

  // A People row: name is the full name
  it("takes name as the full name when there is no full_name", () => {
    openPopover(ana({ name: "Ana Lopez", display_name: "Annie" }));
    const displayName = byTestId("user-popover-display-name")!;
    expect(displayName.textContent).toBe("Display name: Annie");
    expect(displayName.previousElementSibling!.textContent).toContain("Ana Lopez");
  });

  it("shows no display name line without one", () => {
    openPopover(ana({ display_name: null }));
    expect(container.textContent).toContain("Send direct message");
    expect(byTestId("user-popover-display-name")).toBeNull();
  });
});

describe("your own user popover", () => {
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

  const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

  const hover = (user: User) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            <UserPopover user={user}>
              <span>avatar</span>
            </UserPopover>
            <Location />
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

  const buttons = () =>
    Array.from(container.querySelectorAll("button")).map((b) => b.textContent);

  it("opens on your own avatar with Edit profile instead of DM, Block and Report", () => {
    hover({
      id: 1,
      name: "Me",
      email: "me@example.com",
      title: "Founder",
      pronouns: "they/them",
      created_at: "2026-10-28T10:00:00Z",
      updated_at: "2026-10-28T10:00:00Z",
    });

    expect(container.querySelector("[data-testid='user-popover-title']")!.textContent).toBe(
      "Founder"
    );
    expect(buttons()).toEqual(["Edit profile"]);

    act(() => {
      container
        .querySelectorAll("button")[0]
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/user/settings/about"
    );
  });

  it("keeps Send direct message, Block and Report for someone else", () => {
    hover(ana({}));
    expect(buttons()).toEqual(["Send direct message", "Block", "Report"]);
  });
});
