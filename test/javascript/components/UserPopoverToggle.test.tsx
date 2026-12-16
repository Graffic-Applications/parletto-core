/**
 * Clicking the avatar again closes the user popover (PCORE-637): a
 * click or tap pins it open, the next one on the same avatar closes it.
 * A click outside and Escape still close it, and opening another
 * person's popover replaces the open one.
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

const person = (id: number, name: string): User => ({
  id,
  name,
  email: `${name.toLowerCase()}@example.com`,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
});

const ana = person(2, "Ana");
const ben = person(3, "Ben");
const me = person(1, "Me");

describe("toggling the user popover from the avatar", () => {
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

  const render = (users: User[], openOnClick = false) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            {users.map((user) => (
              <UserPopover key={user.id} user={user} openOnClick={openOnClick}>
                <span data-testid={`avatar-${user.name}`}>{user.name[0]}</span>
              </UserPopover>
            ))}
            <p data-testid="elsewhere">Some message</p>
          </PresenceProvider>
        </MemoryRouter>
      );
    });
  };

  const avatar = (user: User) =>
    container.querySelector(`[data-testid='avatar-${user.name}']`)!;

  // The names on the open popovers (the popover in click mode is portaled)
  const openPopovers = () =>
    Array.from(document.body.querySelectorAll("span.truncate")).map(
      (name) => name.textContent
    );

  const fire = (target: Element | Document, event: Event) => {
    act(() => {
      target.dispatchEvent(event);
    });
  };

  const hover = (user: User) =>
    fire(avatar(user), new MouseEvent("mouseover", { bubbles: true }));
  const click = (user: User) =>
    fire(avatar(user), new MouseEvent("click", { bubbles: true }));
  const leave = (user: User) =>
    fire(
      avatar(user),
      new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })
    );

  // The outside-click listener is added 100 ms after opening
  const settle = (ms = 150) =>
    act(() => new Promise((resolve) => setTimeout(resolve, ms)));

  it("opens on a click and closes on a second click on the same avatar", () => {
    render([ana]);

    click(ana);
    expect(openPopovers()).toEqual(["Ana"]);

    click(ana);
    expect(openPopovers()).toEqual([]);

    click(ana);
    expect(openPopovers()).toEqual(["Ana"]);
  });

  it("keeps a popover opened by hover open on the click, then closes on the next", async () => {
    render([ana]);

    hover(ana);
    expect(openPopovers()).toEqual(["Ana"]);

    click(ana);
    leave(ana);
    await settle();
    expect(openPopovers()).toEqual(["Ana"]);

    click(ana);
    expect(openPopovers()).toEqual([]);
  });

  it("toggles on a phone tap, where the emulated hover fires first", () => {
    render([ana]);

    // First tap: mouseover then click
    hover(ana);
    click(ana);
    expect(openPopovers()).toEqual(["Ana"]);

    // Second tap: the pointer is still "over" it, so only the click
    click(ana);
    expect(openPopovers()).toEqual([]);
  });

  it("toggles your own popover too", () => {
    render([me]);

    click(me);
    expect(openPopovers()).toEqual(["Me"]);
    expect(document.body.textContent).toContain("Edit profile");

    click(me);
    expect(openPopovers()).toEqual([]);
  });

  it("still closes on a click elsewhere", async () => {
    render([ana]);
    click(ana);
    await settle();

    fire(
      container.querySelector("[data-testid='elsewhere']")!,
      new MouseEvent("mousedown", { bubbles: true })
    );
    expect(openPopovers()).toEqual([]);
  });

  it("does not close on the mousedown of a click on its own avatar", async () => {
    render([ana]);
    click(ana);
    await settle();

    fire(avatar(ana), new MouseEvent("mousedown", { bubbles: true }));
    expect(openPopovers()).toEqual(["Ana"]);
    click(ana);
    expect(openPopovers()).toEqual([]);
  });

  it("closes on Escape", () => {
    render([ana]);
    click(ana);

    fire(document, new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(openPopovers()).toEqual([]);
  });

  it("switches to another person's popover instead of opening a second", () => {
    render([ana, ben]);

    click(ana);
    expect(openPopovers()).toEqual(["Ana"]);

    click(ben);
    expect(openPopovers()).toEqual(["Ben"]);

    click(ben);
    expect(openPopovers()).toEqual([]);
  });

  it("toggles the People row popover the same way", async () => {
    render([ana, ben], true);

    click(ana);
    expect(openPopovers()).toEqual(["Ana"]);
    click(ana);
    expect(openPopovers()).toEqual([]);

    click(ana);
    click(ben);
    expect(openPopovers()).toEqual(["Ben"]);

    fire(document, new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    expect(openPopovers()).toEqual([]);
  });
});
