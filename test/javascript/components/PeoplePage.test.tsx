/**
 * PCORE-255: the People page lists the organization's members with title,
 * pronouns, status, presence and local time; the search box asks the server
 * for name or title matches; Message opens the DM, creating it if needed.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  PeoplePage,
  PEOPLE_SEARCH_PLACEHOLDER,
  SEARCH_DELAY_MS,
} from "../../../app/javascript/react/components/pages/PeoplePage";
import { peopleService } from "../../../app/javascript/react/lib/services/people";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";

jest.mock("../../../app/javascript/react/lib/services/people", () => ({
  peopleService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { checkExistingDM: jest.fn(), createDM: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Org" } }),
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", time_zone: "UTC" } }),
}));

jest.mock("../../../app/javascript/react/contexts/PresenceContext", () => ({
  usePresence: () => ({
    isOnline: (id: number) => id === 2,
    statusFor: (id: number) =>
      id === 2 ? { emoji: "🌴", text: "On holiday", expires_at: null } : null,
  }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const list = peopleService.list as jest.Mock;
const checkExistingDM = channelsService.checkExistingDM as jest.Mock;
const createDM = channelsService.createDM as jest.Mock;

const person = (id: number, name: string, overrides = {}) => ({
  id,
  name,
  title: null,
  pronouns: null,
  description: null,
  time_zone: null,
  photo_url: null,
  ...overrides,
});

const me = person(1, "Me");
const ada = person(2, "Ada Lovelace", {
  title: "Analyst",
  pronouns: "she/her",
  time_zone: "Asia/Tokyo",
});
const grace = person(3, "Grace Hopper", { title: "Rear admiral" });

const Location = () => <div data-testid="location">{useLocation().pathname}</div>;

describe("PeoplePage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const wait = (ms: number) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));
  const settle = () => wait(0);

  const render = async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () =>
      root.render(
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={["/organizations/7/people"]}>
            <Routes>
              <Route path="/organizations/7/people" element={<PeoplePage />} />
              <Route path="*" element={<Location />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      )
    );
    await settle();
  };

  const rows = () => Array.from(container.querySelectorAll("[data-person-row]"));
  const row = (id: number) => container.querySelector(`[data-person-row="${id}"]`) as HTMLElement;

  const type = async (value: string) => {
    const input = container.querySelector(
      `input[placeholder="${PEOPLE_SEARCH_PLACEHOLDER}"]`
    ) as HTMLInputElement;
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await wait(SEARCH_DELAY_MS + 20);
    await settle();
  };

  beforeEach(() => {
    list.mockReset();
    checkExistingDM.mockReset();
    createDM.mockReset();
    list.mockResolvedValue({ people: [me, ada, grace], page: 1, has_more: false });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("lists everyone with title, pronouns, status, presence and local time", async () => {
    await render();

    expect(list).toHaveBeenCalledWith("", 1);
    expect(rows().map((r) => r.getAttribute("data-person-row"))).toEqual(["1", "2", "3"]);
    const adaRow = row(2).textContent;
    expect(adaRow).toContain("Ada Lovelace");
    expect(adaRow).toContain("she/her");
    expect(adaRow).toContain("Analyst");
    expect(adaRow).toContain("On holiday");
    expect(adaRow).toContain("Online");
    expect(adaRow).toMatch(/\d{1,2}:\d{2} (AM|PM) local time \(9 h ahead\)/);
    expect(row(3).textContent).not.toContain("Online");
    // No Message button for yourself
    expect(row(1).textContent).toContain("(you)");
    expect(row(1).querySelector("button[aria-label^='Message']")).toBeNull();
  });

  it("searches the server by name or title after a pause", async () => {
    await render();
    list.mockResolvedValue({ people: [grace], page: 1, has_more: false });

    await type("  admiral ");

    expect(list).toHaveBeenLastCalledWith("admiral", 1);
    expect(rows().map((r) => r.getAttribute("data-person-row"))).toEqual(["3"]);

    list.mockResolvedValue({ people: [], page: 1, has_more: false });
    await type("nobody");
    expect(container.textContent).toContain("No one matches “nobody”.");
  });

  it("loads the next page on request", async () => {
    list.mockResolvedValueOnce({ people: [me, ada], page: 1, has_more: true });
    list.mockResolvedValueOnce({ people: [grace], page: 2, has_more: false });
    await render();

    const more = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Load more people"
    )!;
    await act(async () => more.click());
    await settle();

    expect(list).toHaveBeenLastCalledWith("", 2);
    expect(rows()).toHaveLength(3);
  });

  // PCORE-349: bots, isOnline would say 2 is online
  const ledger = { id: 2, name: "Ledger bot", bot: true, can_message: true, photo_url: null };
  const quiet = { id: 4, name: "Quiet bot", bot: true, can_message: false, photo_url: null };

  it("lists bots with the BOT badge, no presence, and Message only when you may DM them", async () => {
    list.mockResolvedValue({ people: [me, ledger, quiet], page: 1, has_more: false });
    await render();

    expect(row(2).getAttribute("data-person-bot")).toBe("true");
    expect(row(1).hasAttribute("data-person-bot")).toBe(false);
    expect(row(2).querySelector("[data-testid='bot-badge']")!.textContent).toBe("BOT");
    expect(row(4).querySelector("[data-testid='bot-badge']")).not.toBeNull();
    expect(row(1).querySelector("[data-testid='bot-badge']")).toBeNull();
    expect(row(2).textContent).not.toContain("Online");
    expect(row(2).textContent).not.toContain("On holiday");
    expect(row(2).querySelector("button[aria-label='Message Ledger bot']")).not.toBeNull();
    expect(row(4).querySelector("button[aria-label^='Message']")).toBeNull();
  });

  it("a bot's popover shows its name and BOT, and Send direct message only when allowed", async () => {
    list.mockResolvedValue({ people: [me, ledger, quiet], page: 1, has_more: false });
    await render();

    await act(async () => (row(2).querySelector("button") as HTMLButtonElement).click());
    const popover = document.body.querySelector("[role='dialog'][aria-label='Ledger bot']")!;
    expect(popover.querySelector("[data-testid='bot-badge']")).not.toBeNull();
    expect(popover.textContent).not.toContain("Online");
    expect(popover.textContent).toContain("Send direct message");

    await act(async () => (row(4).querySelector("button") as HTMLButtonElement).click());
    const quietPopover = document.body.querySelector("[role='dialog'][aria-label='Quiet bot']")!;
    expect(quietPopover.querySelector("[data-testid='bot-badge']")).not.toBeNull();
    expect(quietPopover.textContent).not.toContain("Send direct message");
  });

  it("clicking a row opens the user popover", async () => {
    await render();

    const trigger = row(2).querySelector("button") as HTMLButtonElement;
    await act(async () => trigger.click());

    const popover = document.body.querySelector("[role='dialog'][aria-label='Ada Lovelace']");
    expect(popover).not.toBeNull();
    expect(popover!.textContent).toContain("Send direct message");
  });

  it("Message opens the existing DM", async () => {
    checkExistingDM.mockResolvedValue({ exists: true, channel_id: 42 });
    await render();

    const message = row(2).querySelector("button[aria-label='Message Ada Lovelace']") as HTMLButtonElement;
    await act(async () => message.click());
    await settle();

    expect(checkExistingDM).toHaveBeenCalledWith([1, 2]);
    expect(createDM).not.toHaveBeenCalled();
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/42"
    );
  });

  it("Message creates the DM the first time", async () => {
    checkExistingDM.mockResolvedValue({ exists: false });
    createDM.mockResolvedValue({ success: true, channel_id: 43, redirect_url: "/channels/43" });
    await render();

    const message = row(3).querySelector("button[aria-label='Message Grace Hopper']") as HTMLButtonElement;
    await act(async () => message.click());
    await settle();

    expect(createDM).toHaveBeenCalledWith({ member_ids: [1, 3] });
    expect(container.querySelector("[data-testid='location']")!.textContent).toBe(
      "/organizations/7/channels/43"
    );
  });
});
