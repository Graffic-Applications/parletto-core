/**
 * On a phone a tap on an avatar or a name opens the person's profile as a
 * sheet from the bottom, as Slack's does (PCORE-766): a big photo, their
 * title, status and local time, then Message, Block and Report. A hover
 * no longer opens the computer's card there, and the backdrop closes it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, useLocation } from "react-router-dom";
import { PresenceProvider } from "../../../app/javascript/react/contexts/PresenceContext";
import { UserPopover } from "../../../app/javascript/react/components/ui/UserPopover";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { User } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/hooks/useActionCable", () => ({
  useActionCable: () => null,
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), checkExistingDM: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Me", email: "me@example.com", time_zone: "UTC" },
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

jest.mock("../../../app/javascript/react/contexts/BlockedUsersContext", () => ({
  useBlockedUsers: () => ({
    isBlocked: () => false,
    block: jest.fn(),
    unblock: jest.fn(),
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ana: User = {
  id: 2,
  name: "Ana Lopez",
  email: "ana@example.com",
  title: "Head of Design",
  pronouns: "she/her",
  time_zone: "Asia/Tokyo",
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
};

const Location = () => {
  const location = useLocation();
  return <p data-testid="location">{location.pathname}</p>;
};

describe("the profile sheet on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalMatchMedia = window.matchMedia;

  const emulate = (phone: boolean) => {
    window.matchMedia = jest.fn().mockImplementation((query: string) => ({
      matches: phone && query.includes("max-width: 639.98px"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    })) as unknown as typeof window.matchMedia;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
    window.matchMedia = originalMatchMedia;
  });

  const render = (user: User = ana) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
          <PresenceProvider organizationId={7}>
            <UserPopover user={user}>
              <span data-testid="avatar">A</span>
            </UserPopover>
            <Location />
          </PresenceProvider>
        </MemoryRouter>
      );
    });
  };

  const avatar = () => container.querySelector("[data-testid='avatar']")!;
  const sheet = () =>
    document.body.querySelector<HTMLElement>("[data-user-profile-sheet]");

  const tap = (target: Element) => {
    act(() => {
      target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
      target.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    act(() => {
      jest.advanceTimersByTime(20);
    });
  };

  test("a tap opens the sheet with who they are, their time and Message", () => {
    emulate(true);
    render();

    act(() => {
      avatar().dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(sheet()).toBeNull();

    tap(avatar());
    const opened = sheet()!;
    expect(opened.getAttribute("role")).toBe("dialog");
    expect(opened.getAttribute("aria-label")).toBe("Ana Lopez");
    expect(opened.style.transform).toBe("translateY(0)");
    expect(opened.textContent).toContain("Head of Design · she/her");
    expect(opened.textContent).toMatch(/local time \(9 h ahead\)/);
    const buttons = Array.from(opened.querySelectorAll("button")).map(
      (button) => button.textContent
    );
    expect(buttons).toEqual(["", "Message", "Block", "Report"]);
    expect(document.activeElement).toBe(opened);
  });

  test("Message opens the direct message, and the backdrop closes it", async () => {
    emulate(true);
    (channelsService.checkExistingDM as jest.Mock).mockResolvedValue({
      exists: true,
      channel_id: 42,
    });
    render();

    tap(avatar());
    const backdrop = sheet()!.previousElementSibling!;
    act(() => {
      jest.advanceTimersByTime(400);
      backdrop.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(sheet()).toBeNull();

    tap(avatar());
    const message = Array.from(sheet()!.querySelectorAll("button")).find(
      (button) => button.textContent === "Message"
    )!;
    await act(async () => {
      message.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/42"
    );
    expect(sheet()).toBeNull();
  });

  test("a computer keeps the hover card", () => {
    emulate(false);
    render();

    act(() => {
      avatar().parentElement!.dispatchEvent(
        new MouseEvent("mouseover", { bubbles: true })
      );
    });
    expect(sheet()).toBeNull();
    expect(document.body.textContent).toContain("Send direct message");
  });
});
