/**
 * "Jump to date" (PCORE-823): a date divider goes above the first message of
 * each day, and its label opens a menu (a full-screen dialog on a phone)
 * that loads the history around the first message on or after a day and
 * highlights it, like a message link.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { formatISO, startOfDay, subDays, subMonths } from "date-fns";
import { MessageList } from "../../../app/javascript/react/components/messages/MessageList";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import type { Message } from "../../../app/javascript/react/types";

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: {
    index: jest.fn(),
    around: jest.fn(),
    aroundDate: jest.fn(),
    thread: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1 },
    issueAssetCookie: () => Promise.resolve(),
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 1 } }),
}));

jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => ({
  useNotifications: () => ({ markAsRead: () => {} }),
  useNotificationSubscription: () => {},
}));

jest.mock("../../../app/javascript/react/contexts/ThreadPanelContext", () => ({
  useThreadPanel: () => ({ openThread: () => {}, closeThread: () => {} }),
}));

jest.mock("../../../app/javascript/react/lib/hooks", () => {
  const { useMessages } = jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMessages"
  );
  return {
    useMessages,
    useOrganizationRole: () => ({ data: "member" }),
    useNotificationHandlers: () => ({ handleNotification: () => {} }),
  };
});

jest.mock("../../../app/javascript/react/lib/utils/scrollUtils", () => ({
  useScrollToBottom: () => ({ scrollDelayed: jest.fn() }),
}));

jest.mock("react-intersection-observer", () => ({
  useInView: () => ({ ref: () => {}, inView: false }),
}));

jest.mock("../../../app/javascript/react/components/messages/Message", () => ({
  Message: ({ message }: { message: Message }) => (
    <div data-message-id={message.id} />
  ),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const index = messagesService.index as jest.Mock;
const aroundDate = messagesService.aroundDate as jest.Mock;

const message = (id: number, at: Date) =>
  ({ id, created_at: at.toISOString() }) as Message;

const now = new Date();
const today = (hour: number) => new Date(new Date(now).setHours(hour, 0, 0, 0));
const daysAgo = (days: number, hour = 12) =>
  new Date(subDays(startOfDay(now), days).setHours(hour, 0, 0, 0));

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const setPhone = (phone: boolean) =>
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: phone && query.includes("max-width: 767.98px"),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));

describe("MessageList jump to date", () => {
  let container: HTMLDivElement;
  let root: Root;
  const onJumpToLatest = jest.fn();

  const render = () =>
    act(() => {
      root.render(
        <MessageList
          channelId={1}
          currentUserId={1}
          ariaLabel="Messages in #General"
          onJumpToLatest={onJumpToLatest}
        />
      );
    });

  const dividers = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-date-divider]"));
  const ids = () =>
    Array.from(container.querySelectorAll<HTMLElement>("[data-message-id]")).map(
      (el) => Number(el.dataset.messageId)
    );
  const byText = (selector: string, text: string) =>
    Array.from(document.querySelectorAll<HTMLElement>(selector)).find(
      (el) => el.textContent?.trim() === text
    );
  const click = async (el: HTMLElement | undefined) => {
    expect(el).toBeTruthy();
    await act(async () => {
      el!.click();
    });
    await flush();
  };
  const openMenu = (divider = 0) =>
    click(dividers()[divider].querySelector("button")!);

  beforeEach(() => {
    setPhone(false);
    onJumpToLatest.mockReset();
    index.mockReset().mockResolvedValue({
      success: true,
      messages: [
        message(1, daysAgo(40)),
        message(2, daysAgo(1, 9)),
        message(3, daysAgo(1, 15)),
        message(4, today(0)),
      ],
      has_more: false,
      oldest_id: 1,
    });
    aroundDate.mockReset().mockResolvedValue({
      success: true,
      messages: [message(2, daysAgo(1, 9)), message(3, daysAgo(1, 15))],
      has_more: true,
      oldest_id: 2,
      has_newer: true,
      target_id: 2,
      target_thread_root_id: null,
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    document.body.innerHTML = "";
  });

  it("puts a divider above the first message of each day, labelled with the day", async () => {
    render();
    await flush();

    const labels = dividers().map((d) => d.textContent?.trim());
    expect(labels).toHaveLength(3);
    expect(labels.slice(1)).toEqual(["Yesterday", "Today"]);
    // The divider sits right above its day's first message
    expect(dividers()[1].nextElementSibling?.getAttribute("data-message-id")).toBe("2");
  });

  it("opens the menu from a divider and jumps to yesterday, highlighting the message", async () => {
    render();
    await flush();

    await openMenu(2);
    const menu = document.querySelector<HTMLElement>("[role='menu']");
    expect(menu?.getAttribute("aria-label")).toBe("Jump to date");
    expect(
      Array.from(menu!.querySelectorAll("[role='menuitem']")).map((el) => el.textContent)
    ).toEqual([
      "Most recent",
      "Today",
      "Yesterday",
      "Last week",
      "Last month",
      "Jump to a specific date…",
    ]);

    await click(byText("[role='menuitem']", "Yesterday"));

    expect(aroundDate).toHaveBeenCalledWith(1, formatISO(startOfDay(subDays(new Date(), 1))));
    expect(ids()).toEqual([2, 3]);
    expect(onJumpToLatest).toHaveBeenCalled();
    expect(document.querySelector("[role='menu']")).toBeNull();
    expect(
      container.querySelector("[data-message-id='2']")?.getAttribute("data-link-highlight")
    ).toBe("true");
    // Away from the newest page, as after a message link
    expect(byText("button", "Jump to present ↓")).toBeTruthy();
  });

  it("asks for last week and last month from the user's local midnight", async () => {
    render();
    await flush();

    await openMenu();
    await click(byText("[role='menuitem']", "Last week"));
    expect(aroundDate).toHaveBeenLastCalledWith(
      1,
      formatISO(startOfDay(subDays(new Date(), 7)))
    );

    await openMenu();
    await click(byText("[role='menuitem']", "Last month"));
    expect(aroundDate).toHaveBeenLastCalledWith(
      1,
      formatISO(startOfDay(subMonths(new Date(), 1)))
    );
  });

  it("Most recent loads the newest page", async () => {
    render();
    await flush();
    await openMenu();
    await click(byText("[role='menuitem']", "Last week"));
    index.mockClear();

    await openMenu();
    await click(byText("[role='menuitem']", "Most recent"));

    expect(index).toHaveBeenCalledTimes(1);
    expect(ids()).toEqual([1, 2, 3, 4]);
    expect(byText("button", "Jump to present ↓")).toBeUndefined();
  });

  it("jumps to a specific date picked in the dialog", async () => {
    render();
    await flush();

    await openMenu(1);
    await click(byText("[role='menuitem']", "Jump to a specific date…"));
    const dialog = document.querySelector<HTMLElement>("[role='dialog']");
    expect(dialog?.textContent).toContain("Jump to date");
    const input = dialog!.querySelector<HTMLInputElement>("input[type='date']")!;
    // Starts on the divider's day
    expect(input.value).toBe(formatISO(daysAgo(1), { representation: "date" }));

    await act(async () => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )!.set!;
      setValue.call(input, "2026-03-14");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await click(byText("button", "Jump"));

    expect(aroundDate).toHaveBeenCalledWith(1, formatISO(new Date(2026, 2, 14)));
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("opens a full-screen dialog with the choices on a phone", async () => {
    setPhone(true);
    render();
    await flush();

    await openMenu();
    expect(document.querySelector("[role='menu']")).toBeNull();
    const dialog = document.querySelector<HTMLElement>("[role='dialog']");
    expect(dialog?.className).toContain("max-md:inset-0");
    const choices = Array.from(dialog!.querySelectorAll<HTMLElement>("li button"));
    expect(choices.map((b) => b.textContent)).toEqual([
      "Most recent",
      "Today",
      "Yesterday",
      "Last week",
      "Last month",
    ]);
    choices.forEach((b) => expect(b.className).toContain("min-h-11"));
    expect(dialog!.querySelector("input[type='date']")).not.toBeNull();

    await click(byText("li button", "Yesterday"));

    expect(aroundDate).toHaveBeenCalledWith(1, formatISO(startOfDay(subDays(new Date(), 1))));
    expect(document.querySelector("[role='dialog']")).toBeNull();
  });

  it("shows the empty channel when the jump finds no messages", async () => {
    aroundDate.mockResolvedValue({
      success: true,
      messages: [],
      has_more: false,
      oldest_id: null,
      has_newer: false,
      target_id: null,
      target_thread_root_id: null,
    });
    render();
    await flush();

    await openMenu();
    await click(byText("[role='menuitem']", "Yesterday"));

    expect(ids()).toEqual([]);
    expect(container.textContent).toContain("No messages yet");
  });

  describe("floating date pill (PCORE-926)", () => {
    // jsdom has no layout: place each divider and its day's section by hand.
    // A divider below its section's top is one sticky positioning moved
    const place = (rects: [sectionTop: number, dividerTop: number][]) =>
      dividers().forEach((divider, i) => {
        const [sectionTop, dividerTop] = rects[i];
        divider.parentElement!.getBoundingClientRect = () =>
          ({ top: sectionTop }) as DOMRect;
        divider.getBoundingClientRect = () => ({ top: dividerTop }) as DOMRect;
      });
    const scroll = () =>
      act(() => {
        container.querySelector("#messages")!.dispatchEvent(new Event("scroll"));
      });
    const stuck = () => dividers().map((d) => d.hasAttribute("data-stuck"));

    it("floats the divider of the day at the top, with just its pill", async () => {
      render();
      await flush();

      // Every divider is sticky inside its own day's section
      dividers().forEach((d, i) => {
        expect(d.className).toContain("sticky");
        expect(d.parentElement!.hasAttribute("data-day")).toBe(true);
        expect(d.parentElement!.firstElementChild).toBe(d);
        expect(d.parentElement!.querySelector("[data-message-id]")).toBeTruthy();
        expect(i === 0 || d.parentElement !== dividers()[i - 1].parentElement).toBe(true);
      });
      expect(stuck()).toEqual([false, false, false]);

      // Scrolled past the first day's start: its divider floats at the top
      place([[-400, 0], [200, 200], [600, 600]]);
      await scroll();
      expect(stuck()).toEqual([true, false, false]);
      const rules = (d: HTMLElement) =>
        Array.from(d.querySelectorAll("span[aria-hidden='true']")).filter(
          (span) => span.className.includes("h-px")
        );
      rules(dividers()[0]).forEach((r) => expect(r.className).toContain("invisible"));
      rules(dividers()[1]).forEach((r) => expect(r.className).toContain("bg-gray-200"));
      expect(dividers()[0].className).toContain("pointer-events-none");
      expect(dividers()[0].querySelector("button")!.className).toContain("pointer-events-auto");

      // Further down, yesterday's takes over and the first goes back inline
      // (the first day's divider is pushed to its section's end, so moved too)
      place([[-900, -350], [-300, 0], [100, 100]]);
      await scroll();
      expect(stuck()).toEqual([false, true, false]);
      expect(dividers()[1].textContent?.trim()).toBe("Yesterday");
      rules(dividers()[0]).forEach((r) => expect(r.className).toContain("bg-gray-200"));

      // The floating pill still opens Jump to date
      await openMenu(1);
      expect(document.querySelector("[role='menu']")?.getAttribute("aria-label")).toBe(
        "Jump to date"
      );
    });
  });
});
