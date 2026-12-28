/**
 * The channel search lists the user's DMs beside channels, and
 * works from the keyboard as a listbox driven by the input.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ChannelNewForm } from "../../../app/javascript/react/components/forms/ChannelNewForm";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { search: jest.fn(), create: jest.fn(), join: jest.fn(), show: jest.fn() },
}));

let mockUserRole = "member";
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme", user_role: mockUserRole } }),
}));

// The live events the list listens to: a channel made private leaves it
let mockNotificationHandler: ((data: Record<string, unknown>) => void) | null = null;
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotificationSubscription: (handler: (data: Record<string, unknown>) => void) => {
    mockNotificationHandler = handler;
  },
}));

jest.mock("../../../app/javascript/react/components/forms/AddPeopleToChannelDialog", () => ({
  __esModule: true,
  default: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const search = channelsService.search as jest.Mock;

const channel = (id: number, name: string, score: number) => ({
  id,
  name,
  score,
  member_count: 2,
  is_member: true,
  archived: false,
});

// What the server answers for "al": a DM with Alice beats a fuzzy channel match
const RESPONSE = {
  channels: [channel(1, "general", 45), channel(2, "all-hands", 80)],
  direct_messages: [{ id: 9, name: "Alice Archer", score: 80 }],
};

let pathname = "";
const Where = () => {
  pathname = useLocation().pathname;
  return null;
};

const typeInto = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  act(() => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("quick switcher results", () => {
  let container: HTMLDivElement;
  let root: Root;

  const mount = () => {
    search.mockReset().mockResolvedValue(RESPONSE);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    act(() => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter
            initialEntries={[
              {
                pathname: "/organizations/7/channels/new",
                state: { quickSwitcherFrom: "/organizations/7/channels/1" },
              },
            ]}
          >
            <Routes>
              <Route path="/organizations/:organizationId/channels/new" element={<ChannelNewForm />} />
            </Routes>
            <Where />
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  beforeEach(() => {
    jest.useFakeTimers();
    mockUserRole = "member";
    mount();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  const input = () => document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
  const optionNames = () =>
    Array.from(document.querySelectorAll('[role="listbox"] [role="option"]')).map(
      (o) => o.querySelector(".font-medium")?.textContent
    );
  const active = () => document.getElementById(input().getAttribute("aria-activedescendant")!);

  const settleSearch = () =>
    act(async () => {
      jest.advanceTimersByTime(500);
      await Promise.resolve();
    });

  const key = (k: string) =>
    act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true, cancelable: true }));
      await Promise.resolve();
    });

  it("lists DMs beside channels, best match first, filtered by the same query", async () => {
    typeInto(input(), "al");
    await settleSearch();

    expect(search).toHaveBeenLastCalledWith("al");
    expect(optionNames()).toEqual(["all-hands", "Alice Archer", "general"]);
    expect(input().getAttribute("aria-controls")).toBe(
      document.querySelector('[role="listbox"]')!.id
    );
  });

  it("drops a channel made private that the user isn't in, and keeps one they are in (PCORE-828)", async () => {
    search.mockResolvedValue({
      channels: [channel(2, "all-hands", 80), { ...channel(3, "alpha", 60), is_member: false }],
      direct_messages: [],
    });
    typeInto(input(), "al");
    await settleSearch();
    expect(optionNames()).toEqual(["all-hands", "alpha"]);

    act(() => {
      mockNotificationHandler!({ type: "channel_updated", channel_id: 3, channel_kind: "private_channel" });
      mockNotificationHandler!({ type: "channel_updated", channel_id: 2, channel_kind: "private_channel" });
    });
    expect(optionNames()).toEqual(["all-hands"]);
  });

  it("highlights the first match, moves with the arrow keys and opens the highlighted one on Enter", async () => {
    typeInto(input(), "al");
    await settleSearch();

    expect(active()?.textContent).toContain("all-hands");
    expect(active()?.getAttribute("aria-selected")).toBe("true");

    await key("ArrowDown");
    expect(active()?.textContent).toContain("Alice Archer");

    await key("ArrowUp");
    await key("ArrowUp");
    expect(active()?.textContent).toContain("general");

    await key("ArrowDown");
    await key("ArrowDown");
    await key("Enter");
    expect(pathname).toBe("/organizations/7/channels/9");
  });

  it("searches right away when Enter beats the debounce", async () => {
    typeInto(input(), "al");
    await key("Enter");
    await act(async () => {
      await Promise.resolve();
    });

    expect(search).toHaveBeenLastCalledWith("al");
    expect(pathname).toBe("/organizations/7/channels/2");
  });

  it("goes back to where it was opened from on Escape", async () => {
    await key("Escape");

    expect(pathname).toBe("/organizations/7/channels/1");
  });

  // jsdom's navigator.platform is "" so this is the non-Mac hint
  it("says in the placeholder that typing a name creates a channel, and shows the shortcut", () => {
    expect(input().placeholder).toBe("Search or type a new channel name…");
    expect(input().getAttribute("aria-keyshortcuts")).toBe("Control+K");
    const kbd = input().parentElement!.querySelector("kbd")!;
    expect(kbd.textContent).toBe("Ctrl K");
    expect(kbd.getAttribute("aria-hidden")).toBe("true");
  });

  describe("empty state", () => {
    const hint = () => document.getElementById("quick-switcher-create-hint");
    const createRow = () =>
      Array.from(document.querySelectorAll("span")).find((el) =>
        el.textContent?.startsWith("Create Channel")
      );

    it("says how to create a channel before anything is typed", async () => {
      await settleSearch();

      expect(search).toHaveBeenLastCalledWith("");
      expect(hint()?.textContent).toContain("Type a name to create a channel");
      expect(input().getAttribute("aria-describedby")).toBe("quick-switcher-create-hint");
      expect(optionNames()).toEqual(["all-hands", "Alice Archer", "general"]);
      expect(createRow()).toBeUndefined();
    });

    it("keeps the hint for one character and swaps it for the create row from two", async () => {
      typeInto(input(), "k");
      await settleSearch();
      expect(hint()).not.toBeNull();
      expect(createRow()).toBeUndefined();

      typeInto(input(), "ki");
      expect(hint()).toBeNull();
      expect(input().hasAttribute("aria-describedby")).toBe(false);
      expect(createRow()?.textContent).toBe('Create Channel "ki"');
    });

    it("focuses the search when the hint is clicked", async () => {
      await settleSearch();
      act(() => input().blur());
      act(() => hint()!.click());
      expect(document.activeElement).toBe(input());
    });

    it("has no hint or create wording for a guest, who can't create channels", async () => {
      act(() => root.unmount());
      container.remove();
      mockUserRole = "guest";
      mount();
      await settleSearch();

      expect(hint()).toBeNull();
      expect(input().placeholder).toBe("Search your channels and direct messages…");
    });
  });
});
