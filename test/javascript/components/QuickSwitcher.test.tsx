/**
 * PCORE-190: the channel search lists the user's DMs beside channels, and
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

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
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

  beforeEach(() => {
    jest.useFakeTimers();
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

  // PCORE-196; jsdom's navigator.platform is "" so this is the non-Mac hint
  it("mentions DMs in the placeholder and shows the shortcut", () => {
    expect(input().placeholder).toBe("Search channels and direct messages, or create a channel…");
    expect(input().getAttribute("aria-keyshortcuts")).toBe("Control+K");
    const kbd = input().parentElement!.querySelector("kbd")!;
    expect(kbd.textContent).toBe("Ctrl K");
    expect(kbd.getAttribute("aria-hidden")).toBe("true");
  });
});
