/**
 * The sidebar search box opens a panel of matching messages.
 * Picking one opens its channel, or its thread for a reply.
 * And links to the exact message (?message=:id).
 * Past the newest 50 matches, "Load older" fetches the next page by cursor.
 * in:/from: filters show as removable chips; the channel header can open the box.
 * Plain text also lists matching channels and people above the messages.
 * On a phone a channel header opens it full-screen, prefilled (MessageSearchOverlay).
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  MessageSearch,
  MessageSearchOverlay,
  SEARCH_DEBOUNCE_MS,
} from "../../../app/javascript/react/components/search/MessageSearch";
import { handleShellBack } from "../../../app/javascript/react/lib/utils/shellBack";
import { messageSearchService } from "../../../app/javascript/react/lib/services/messageSearch";
import { openMessageSearch } from "../../../app/javascript/react/lib/utils/messageSearchFilters";
import { channelsService } from "../../../app/javascript/react/lib/services/channels";
import { peopleService } from "../../../app/javascript/react/lib/services/people";

jest.mock("../../../app/javascript/react/lib/services/messageSearch", () => ({
  messageSearchService: { search: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { search: jest.fn(), checkExistingDM: jest.fn(), createDM: jest.fn() },
}));
jest.mock("../../../app/javascript/react/lib/services/people", () => ({
  peopleService: { list: jest.fn() },
}));
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const searchMock = messageSearchService.search as jest.Mock;
const placesMock = channelsService.search as jest.Mock;
const peopleMock = peopleService.list as jest.Mock;
const checkDmMock = channelsService.checkExistingDM as jest.Mock;
const createDmMock = channelsService.createDM as jest.Mock;

const results = {
  query: "launch",
  messages: [
    {
      id: 41,
      created_at: new Date().toISOString(),
      thread_root_id: 40,
      excerpt: "Launch moved to Monday",
      channel: { id: 3, name: "general", kind: "public_channel" },
      user: { id: 2, name: "Bea" },
    },
    {
      id: 40,
      created_at: new Date().toISOString(),
      thread_root_id: null,
      excerpt: "Launch plan for Friday",
      channel: { id: 5, name: "Cai", kind: "direct_message" },
      user: { id: 3, name: "Cai" },
    },
  ],
  has_more: false,
  next_before: null,
};

const match = (id: number) => ({
  id,
  created_at: new Date().toISOString(),
  thread_root_id: null,
  excerpt: `Standup note ${id}`,
  channel: { id: 3, name: "general", kind: "public_channel" },
  user: { id: 2, name: "Bea" },
});

const matches = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => match(from - i));

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

const CurrentPath = () => {
  const location = useLocation();
  return <div data-testid="path">{location.pathname + location.search}</div>;
};

describe("MessageSearch", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7"]}>
            <MessageSearch organizationId={7} />
            <Routes>
              <Route path="*" element={<CurrentPath />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const input = () => container.querySelector<HTMLInputElement>('input[aria-label="Search people, channels and messages"]')!;
  const panel = () => container.querySelector('[aria-label="Search results"]');
  const path = () => container.querySelector('[data-testid="path"]')!.textContent;

  const type = async (value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => { await new Promise((r) => setTimeout(r, SEARCH_DEBOUNCE_MS + 20)); });
    await flush();
  };

  // The matches and "Load older", not the filter chips
  const resultButtons = () =>
    Array.from(panel()!.querySelectorAll('ul:not([aria-label="Search filters"]) button'));

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    searchMock.mockReset();
    placesMock.mockReset().mockResolvedValue({ channels: [], direct_messages: [] });
    peopleMock.mockReset().mockResolvedValue({ people: [], page: 1, has_more: false });
    checkDmMock.mockReset();
    createDmMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("searches after a pause in typing and lists the matches", async () => {
    searchMock.mockResolvedValue(results);
    await render();

    await type("launch");

    expect(searchMock).toHaveBeenCalledTimes(1);
    expect(searchMock).toHaveBeenCalledWith("launch");
    expect(panel()!.textContent).toContain("Launch moved to Monday");
    expect(panel()!.textContent).toContain("in thread");
    expect(panel()!.textContent).toContain("Launch plan for Friday");
    expect(resultButtons()).toHaveLength(2);
  });

  it("shows each author's avatar, marks the searched words and lists files as chips", async () => {
    searchMock.mockResolvedValue({
      query: "in:#general Report plans",
      text: "Report plans",
      filters: { channel: { id: 3, name: "general" }, from: null },
      messages: [
        {
          ...match(50),
          excerpt: "Here are the plans for the quarterly report",
          files: [{ id: 9, filename: "report.pdf", content_type: "application/pdf" }],
          user: { id: 2, name: "Bea", photo_url: "https://example.test/bea.png" },
        },
        { ...match(49), excerpt: "No photo", user: { id: 3, name: "cai", photo_url: null } },
      ],
      has_more: false,
      next_before: null,
    });
    await render();

    await type("in:#general Report plans");

    const [first, second] = resultButtons();
    const avatars = [first, second].map((row) => row.querySelector('[data-testid="user-avatar"]')!);
    expect(avatars[0].className).toContain("w-9 h-9");
    expect(avatars[0].querySelector("img")!.getAttribute("src")).toBe("https://example.test/bea.png");
    expect(avatars[1].querySelector("img")).toBeNull();
    expect(avatars[1].textContent).toBe("C");

    // Case-insensitive, the filter's words left alone
    const marks = Array.from(first.querySelectorAll("mark")).map((mark) => mark.textContent);
    expect(marks).toEqual(["plans", "report", "report"]);
    expect(first.querySelector("p")!.textContent).toBe("Here are the plans for the quarterly report");

    const chips = first.querySelectorAll('[data-testid="search-result-file"]');
    expect(Array.from(chips).map((chip) => chip.textContent)).toEqual(["report.pdf"]);
    expect(first.textContent).not.toContain("[");
    expect(second.querySelector('[data-testid="search-result-file"]')).toBeNull();
    expect(second.querySelector("mark")).toBeNull();
  });

  it("does not search for a single character", async () => {
    await render();

    await type("l");

    expect(searchMock).not.toHaveBeenCalled();
    expect(panel()).toBeNull();
  });

  it("opens the thread for a reply, linking to the reply", async () => {
    searchMock.mockResolvedValue(results);
    await render();
    await type("launch");

    await act(async () => resultButtons()[0].click());

    expect(path()).toBe("/organizations/7/channels/3/threads/40?message=41");
    expect(panel()).toBeNull();
  });

  it("opens the channel for a top-level message, linking to the message", async () => {
    searchMock.mockResolvedValue(results);
    await render();
    await type("launch");

    await act(async () => resultButtons()[1].click());

    expect(path()).toBe("/organizations/7/channels/5?message=40");
  });

  it("says so when nothing matches", async () => {
    searchMock.mockResolvedValue({ query: "zebra", messages: [], has_more: false, next_before: null });
    await render();

    await type("zebra");

    expect(panel()!.textContent).toContain("No messages match “zebra”.");
  });

  it("closes the panel on Escape and clears the box", async () => {
    searchMock.mockResolvedValue(results);
    await render();
    await type("launch");

    await act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });

    expect(panel()).toBeNull();
    expect(input().value).toBe("");
  });

  const loadOlderButton = () =>
    resultButtons().find((b) => /Load older|Loading/.test(b.textContent || ""));
  const resultRows = () => resultButtons().filter((b) => b !== loadOlderButton());

  it("loads older matches with the cursor until there are no more", async () => {
    searchMock
      .mockResolvedValueOnce({ query: "standup", messages: matches(60, 11), has_more: true, next_before: "cursor-1" })
      .mockResolvedValueOnce({ query: "standup", messages: matches(10, 1), has_more: false, next_before: null });
    await render();
    await type("standup");

    expect(searchMock).toHaveBeenCalledWith("standup");
    expect(resultRows()).toHaveLength(50);
    expect(loadOlderButton()!.textContent).toBe("Load older");

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(searchMock).toHaveBeenLastCalledWith("standup", "cursor-1");
    expect(resultRows()).toHaveLength(60);
    expect(panel()!.textContent).toContain("Standup note 1");
    expect(loadOlderButton()).toBeUndefined();
  });

  it("does not show the button when every match fits on one page", async () => {
    searchMock.mockResolvedValue(results);
    await render();
    await type("launch");

    expect(resultRows()).toHaveLength(2);
    expect(loadOlderButton()).toBeUndefined();
  });

  it("keeps the matches and the button after a failed load so it can be retried", async () => {
    searchMock
      .mockResolvedValueOnce({ query: "standup", messages: matches(60, 11), has_more: true, next_before: "cursor-1" })
      .mockRejectedValueOnce(new Error("boom"))
      .mockResolvedValueOnce({ query: "standup", messages: matches(10, 1), has_more: false, next_before: null });
    await render();
    await type("standup");

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(resultRows()).toHaveLength(50);
    expect(panel()!.textContent).toContain("Couldn’t load older matches.");
    expect(loadOlderButton()!.disabled).toBe(false);

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(resultRows()).toHaveLength(60);
    expect(loadOlderButton()).toBeUndefined();
  });

  const filtered = (query: string, filters: object) => ({ ...results, query, filters });
  const chips = () =>
    Array.from(container.querySelectorAll('[aria-label="Search filters"] li')).map((li) => li.textContent);
  const removeButton = (label: string) =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="Remove filter ${label}"]`)!;

  it("shows the filters the server found as chips, and none without filters", async () => {
    searchMock.mockResolvedValue(
      filtered("in:General from:ana launch", { channel: { id: 3, name: "general" }, from: "ana" })
    );
    await render();

    await type("in:General from:ana launch");

    expect(chips()).toEqual(["in #general", "from ana"]);
    expect(resultRows()).toHaveLength(2);

    searchMock.mockResolvedValue(filtered("launch", { channel: null, from: null }));
    await type("launch");

    expect(container.querySelector('[aria-label="Search filters"]')).toBeNull();
  });

  it("removing a chip takes the filter out of the box and searches again", async () => {
    searchMock
      .mockResolvedValueOnce(filtered("launch in:general from:ana", { channel: { id: 3, name: "general" }, from: "ana" }))
      .mockResolvedValueOnce(filtered("launch from:ana", { channel: null, from: "ana" }));
    await render();
    await type("launch in:general from:ana");

    await act(async () => removeButton("in #general").click());
    expect(input().value).toBe("launch from:ana");
    expect(document.activeElement).toBe(input());
    await act(async () => { await new Promise((r) => setTimeout(r, SEARCH_DEBOUNCE_MS + 20)); });
    await flush();

    expect(searchMock).toHaveBeenLastCalledWith("launch from:ana");
    expect(chips()).toEqual(["from ana"]);
  });

  it("opens with the text another component asks for, focused", async () => {
    searchMock.mockResolvedValue(filtered("in:general", { channel: { id: 3, name: "general" }, from: null }));
    await render();

    await act(async () => openMessageSearch("in:general "));
    expect(input().value).toBe("in:general ");
    expect(document.activeElement).toBe(input());
    await act(async () => { await new Promise((r) => setTimeout(r, SEARCH_DEBOUNCE_MS + 20)); });
    await flush();

    expect(searchMock).toHaveBeenCalledWith("in:general");
    expect(chips()).toEqual(["in #general"]);
  });

  it("mentions the filters in the placeholder", async () => {
    await render();

    expect(input().placeholder).toBe("Search (in:, from:)");
  });

  it("shows chips for in:@, dates and has:link, and removing one takes it out of the box", async () => {
    const query = "in:@ana after:2026-10-01 before:2026-10-15 has:link launch";
    searchMock
      .mockResolvedValueOnce(
        filtered(query, { channel: null, dm: "ana", from: null, after: "2026-10-01", before: "2026-10-15", has_link: true })
      )
      .mockResolvedValue(filtered("launch", { channel: null, from: null }));
    await render();
    await type(query);

    expect(searchMock).toHaveBeenCalledWith(query);

    expect(chips()).toEqual(["in @ana", "after 2026-10-01", "before 2026-10-15", "has link"]);

    await act(async () => removeButton("has link").click());
    expect(input().value).toBe("in:@ana after:2026-10-01 before:2026-10-15 launch");
  });

  it("shows a chip each for has:link, has:file and has:image, and removes only the one tapped", async () => {
    const query = "has:file deploy has:image has:link";
    searchMock
      .mockResolvedValueOnce(
        filtered(query, { channel: null, from: null, has_link: true, has_file: true, has_image: true })
      )
      .mockResolvedValue(filtered("deploy has:image has:link", { channel: null, from: null }));
    await render();
    await type(query);

    expect(chips()).toEqual(["has link", "has file", "has image"]);

    await act(async () => removeButton("has file").click());
    expect(input().value).toBe("deploy has:image has:link");
  });

  it("shows chips for on:, during:, is:thread, has:pin and has:reaction, and removes only the one tapped", async () => {
    const query = "on:2026-12-01 during:2026-12 is:thread has:pin has:reaction deploy";
    searchMock
      .mockResolvedValueOnce(
        filtered(query, {
          channel: null,
          from: null,
          on: "2026-12-01",
          during: "2026-12",
          is_thread: true,
          has_pin: true,
          has_reaction: true,
        })
      )
      .mockResolvedValue(filtered("on:2026-12-01 during:2026-12 has:pin has:reaction deploy", { channel: null, from: null }));
    await render();
    await type(query);

    expect(chips()).toEqual(["on 2026-12-01", "during 2026-12", "in threads", "has pin", "has reaction"]);

    await act(async () => removeButton("in threads").click());
    expect(input().value).toBe("on:2026-12-01 during:2026-12 has:pin has:reaction deploy");
  });

  const help = () => container.querySelector('[aria-label="Search filters help"]');

  it("lists the filters while the box is focused and nearly empty", async () => {
    searchMock.mockResolvedValue(results);
    await render();
    expect(help()).toBeNull();

    await act(async () => input().focus());
    expect(help()!.textContent).toContain("in:@namein your DMs with someone");
    expect(help()!.textContent).toContain("before:YYYY-MM-DDsent before that day");
    expect(help()!.textContent).toContain("has:linkmessages with a link");
    expect(help()!.textContent).toContain("has:filemessages with a file");
    expect(help()!.textContent).toContain("has:imagemessages with an image");
    expect(help()!.textContent).toContain("on:YYYY-MM-DDsent that day");
    expect(help()!.textContent).toContain("during:YYYY-MMsent that month (or YYYY, year)");
    expect(help()!.textContent).toContain("is:threadreplies in threads");
    expect(help()!.textContent).toContain("has:pinpinned messages");
    expect(help()!.textContent).toContain("has:reactionmessages with a reaction");

    await type("l");
    expect(help()).not.toBeNull();

    await type("launch");
    expect(help()).toBeNull();
    expect(panel()).not.toBeNull();
  });

  describe("channels and people", () => {
    const channel = (id: number, name: string, extra: object = {}) => ({
      id,
      name,
      kind: "public_channel",
      member_count: 3,
      is_member: true,
      archived: false,
      score: 80,
      ...extra,
    });
    const places = {
      channels: [
        channel(11, "launch-team", { kind: "private_channel", score: 90 }),
        channel(12, "launch-ideas", { is_member: false, score: 70 }),
      ],
      direct_messages: [
        { id: 21, name: "Lana Launch", score: 85 },
        { id: 22, name: "Lana Launch, Bea", score: 60 },
      ],
    };
    const people = {
      people: [
        { id: 31, name: "Lana Launch", title: "Launch lead", photo_url: null },
        { id: 32, name: "Launch bot", bot: true, can_message: false, photo_url: null },
        { id: 1, name: "Me", photo_url: null },
      ],
      page: 1,
      has_more: false,
    };

    const section = (label: string) => panel()!.querySelector(`ul[aria-label="${label}"]`);
    const rows = (label: string) => Array.from(section(label)?.querySelectorAll("button") ?? []);
    const headings = () => Array.from(panel()!.querySelectorAll("h3")).map((h) => h.textContent);
    const press = async (target: Element, key: string) => {
      await act(async () => {
        target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      });
    };

    beforeEach(() => {
      searchMock.mockResolvedValue(results);
      placesMock.mockResolvedValue(places);
      peopleMock.mockResolvedValue(people);
    });

    it("lists matching channels and people above the messages", async () => {
      await render();
      await type("launch");

      expect(placesMock).toHaveBeenCalledWith("launch", { includePrivate: true });
      expect(peopleMock).toHaveBeenCalledWith("launch");
      expect(headings()).toEqual(["Channels", "People", "Messages"]);
      // Best match first; the one-to-one DM with Lana is listed as Lana
      expect(rows("Channels").map((b) => b.textContent)).toEqual([
        "launch-team",
        "launch-ideasNot joined",
        "Lana Launch, BeaDirect message",
      ]);
      expect(rows("People").map((b) => b.textContent)).toEqual([
        "LLana LaunchLaunch lead",
        "LLaunch botBOT",
        "MMe(you)",
      ]);
      expect(panel()!.textContent).toContain("Launch moved to Monday");
    });

    it("shows at most five of each", async () => {
      placesMock.mockResolvedValue({
        channels: Array.from({ length: 8 }, (_, i) => channel(100 + i, `launch-${i}`)),
        direct_messages: [],
      });
      peopleMock.mockResolvedValue({
        people: Array.from({ length: 8 }, (_, i) => ({ id: 200 + i, name: `Launch ${i}`, photo_url: null })),
        page: 1,
        has_more: false,
      });
      await render();
      await type("launch");

      expect(rows("Channels")).toHaveLength(5);
      expect(rows("People")).toHaveLength(5);
    });

    it("opens a channel or a DM", async () => {
      await render();
      await type("launch");

      await act(async () => rows("Channels")[1].click());
      expect(path()).toBe("/organizations/7/channels/12");
      expect(panel()).toBeNull();

      await type("launch ");
      await act(async () => rows("Channels")[2].click());
      expect(path()).toBe("/organizations/7/channels/22");
    });

    it("opens the DM with a person, creating it the first time", async () => {
      checkDmMock.mockResolvedValueOnce({ exists: true, channel_id: 21 });
      await render();
      await type("launch");

      await act(async () => rows("People")[0].click());
      await flush();
      expect(checkDmMock).toHaveBeenCalledWith([1, 31]);
      expect(createDmMock).not.toHaveBeenCalled();
      expect(path()).toBe("/organizations/7/channels/21");
      expect(panel()).toBeNull();

      checkDmMock.mockResolvedValueOnce({ exists: false });
      createDmMock.mockResolvedValueOnce({ channel_id: 40 });
      await type("lana");
      await act(async () => rows("People")[0].click());
      await flush();
      expect(createDmMock).toHaveBeenCalledWith({ member_ids: [1, 31] });
      expect(path()).toBe("/organizations/7/channels/40");
    });

    it("opens yourself, or a bot you can't message, on the People page", async () => {
      await render();
      await type("launch");

      await act(async () => rows("People")[1].click());
      expect(path()).toBe("/organizations/7/people");
      expect(checkDmMock).not.toHaveBeenCalled();

      await type("launch ");
      await act(async () => rows("People")[2].click());
      expect(path()).toBe("/organizations/7/people");
      expect(checkDmMock).not.toHaveBeenCalled();
    });

    it("lists no channels or people for a filtered search", async () => {
      searchMock.mockResolvedValue(filtered("in:general launch", { channel: { id: 3, name: "general" }, from: null }));
      await render();
      await type("in:general launch");

      expect(placesMock).not.toHaveBeenCalled();
      expect(peopleMock).not.toHaveBeenCalled();
      expect(section("Channels")).toBeNull();
      expect(headings()).toEqual([]);
      expect(resultRows()).toHaveLength(2);
    });

    it("leaves out the sections when nothing else matches", async () => {
      placesMock.mockResolvedValue({ channels: [], direct_messages: [] });
      peopleMock.mockResolvedValue({ people: [], page: 1, has_more: false });
      await render();
      await type("launch");

      expect(headings()).toEqual([]);
      expect(resultRows()).toHaveLength(2);
    });

    it("moves through the rows with the arrow keys and back to the box", async () => {
      await render();
      await type("launch");
      expect(panel()!.querySelectorAll("[data-search-option]")).toHaveLength(8);

      await act(async () => input().focus());
      await press(input(), "ArrowDown");
      expect(document.activeElement).toBe(rows("Channels")[0]);
      await press(document.activeElement!, "ArrowDown");
      await press(document.activeElement!, "ArrowDown");
      await press(document.activeElement!, "ArrowDown");
      expect(document.activeElement).toBe(rows("People")[0]);
      await press(document.activeElement!, "ArrowUp");
      expect(document.activeElement).toBe(rows("Channels")[2]);
      await act(async () => rows("Channels")[0].focus());
      await press(rows("Channels")[0], "ArrowUp");
      expect(document.activeElement).toBe(input());

      await press(rows("People")[0], "Escape");
      expect(panel()).toBeNull();
      expect(input().value).toBe("");
      expect(document.activeElement).toBe(input());
    });
  });
});

describe("MessageSearchOverlay", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;

  const render = async (initialQuery: string) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={["/organizations/7/channels/3"]}>
            <MessageSearchOverlay organizationId={7} initialQuery={initialQuery} onClose={onClose} />
            <Routes>
              <Route path="*" element={<CurrentPath />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  // Portalled to the body, outside the container
  const overlay = () => document.querySelector("[data-search-overlay]");
  const input = () =>
    overlay()!.querySelector<HTMLInputElement>('input[aria-label="Search people, channels and messages"]')!;
  const panel = () => overlay()!.querySelector('[aria-label="Search results"]');
  const path = () => container.querySelector('[data-testid="path"]')!.textContent;
  const wait = () => act(async () => { await new Promise((r) => setTimeout(r, SEARCH_DEBOUNCE_MS + 20)); });

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    searchMock.mockReset().mockResolvedValue({ ...results, query: "in:#general" });
    placesMock.mockReset().mockResolvedValue({ channels: [], direct_messages: [] });
    peopleMock.mockReset().mockResolvedValue({ people: [], page: 1, has_more: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("opens over the page with the prefill focused, the caret after it, and searches it", async () => {
    await render("in:#general ");

    expect(overlay()!.parentElement).toBe(document.body);
    expect(container.contains(overlay())).toBe(false);
    expect(input().value).toBe("in:#general ");
    expect(document.activeElement).toBe(input());
    expect(input().selectionStart).toBe("in:#general ".length);
    expect(input().selectionEnd).toBe("in:#general ".length);

    await wait();
    await flush();

    expect(searchMock).toHaveBeenCalledWith("in:#general");
    expect(panel()!.textContent).toContain("Launch moved to Monday");
  });

  it("shows the filter help with no prefill", async () => {
    await render("");

    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    expect(overlay()!.querySelector('[aria-label="Search filters help"]')).not.toBeNull();
  });

  it("closes once a result is opened", async () => {
    await render("in:#general ");
    await wait();
    await flush();

    const firstResult = panel()!.querySelector<HTMLButtonElement>("[data-search-option]")!;
    await act(async () => firstResult.click());

    expect(path()).toBe("/organizations/7/channels/3/threads/40?message=41");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("closes with its back arrow, Escape and the app's back button", async () => {
    await render("in:#general ");

    await act(async () => overlay()!.querySelector<HTMLButtonElement>('button[aria-label="Close search"]')!.click());
    expect(onClose).toHaveBeenCalledTimes(1);

    await act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);

    expect(handleShellBack()).toBe(true);
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("clearing the box keeps it open, with the keyboard up", async () => {
    await render("in:#general ");
    const clearButton = overlay()!.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!;

    // A tap's mousedown would move focus to the button and drop the keyboard
    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    expect(clearButton.dispatchEvent(mouseDown)).toBe(false);
    act(() => input().blur());
    await act(async () => clearButton.click());

    expect(input().value).toBe("");
    expect(document.activeElement).toBe(input());
    expect(onClose).not.toHaveBeenCalled();
    expect(overlay()!.querySelector('[aria-label="Search filters help"]')).not.toBeNull();
  });

  it("tapping a filter in the help types it into the box", async () => {
    await render("");
    const filter = (syntax: string) =>
      Array.from(
        overlay()!.querySelectorAll<HTMLButtonElement>('[aria-label="Search filters help"] button')
      ).find((button) => button.textContent!.startsWith(syntax))!;

    const mouseDown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    expect(filter("from:name").dispatchEvent(mouseDown)).toBe(false);
    await act(async () => filter("from:name").click());
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });

    expect(input().value).toBe("from:");
    expect(document.activeElement).toBe(input());
    expect(input().selectionStart).toBe("from:".length);

    // After what is already there (the help stays below two characters)
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input(), "q ");
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => filter("has:link").click());
    expect(input().value).toBe("q has:link ");

    await act(async () => overlay()!.querySelector<HTMLButtonElement>('button[aria-label="Clear search"]')!.click());
    await act(async () => filter("in:#channel").click());
    expect(input().value).toBe("in:#");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("ignores the sidebar's open event", async () => {
    await render("in:#general ");

    await act(async () => openMessageSearch("in:#random "));

    expect(input().value).toBe("in:#general ");
  });
});

// Slack's search start screen (PCORE-845): with an empty box, the searches
// run before in this organization, and shortcut chips for common filters
describe("MessageSearch start screen", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (organizationId = 7) => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[`/organizations/${organizationId}`]}>
            <MessageSearch key={organizationId} organizationId={organizationId} />
            <Routes>
              <Route path="*" element={<CurrentPath />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>
      );
    });
  };

  const input = () => container.querySelector<HTMLInputElement>('input[aria-label="Search people, channels and messages"]')!;
  const recentList = () => container.querySelector('[aria-label="Recent searches"]');
  const recents = () =>
    Array.from(recentList()?.querySelectorAll("li") ?? []).map((row) => row.textContent);
  const recentButton = (text: string) =>
    Array.from(recentList()!.querySelectorAll<HTMLButtonElement>("button[data-search-option]")).find(
      (button) => button.textContent === text
    )!;
  const shortcuts = () => container.querySelector('[aria-label="Search shortcuts"]');
  const chip = (label: string) =>
    Array.from(shortcuts()!.querySelectorAll<HTMLButtonElement>("button")).find(
      (button) => button.textContent === label
    )!;
  const resultButtons = () =>
    Array.from(
      container.querySelectorAll<HTMLButtonElement>('[aria-label="Search results"] ul:not([aria-label="Search filters"]) button')
    );

  const setValue = async (value: string) => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    await act(async () => {
      setter.call(input(), value);
      input().dispatchEvent(new Event("input", { bubbles: true }));
    });
  };
  const type = async (value: string) => {
    await setValue(value);
    await act(async () => { await new Promise((r) => setTimeout(r, SEARCH_DEBOUNCE_MS + 20)); });
    await flush();
  };
  const pressEnter = () =>
    act(async () => {
      input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
  // Type a search and run it with Enter, then empty the box again
  const runSearch = async (text: string) => {
    await type(text);
    await pressEnter();
    await setValue("");
  };

  beforeEach(() => {
    window.localStorage.clear();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    searchMock.mockReset().mockImplementation((query: string) => Promise.resolve({ ...results, query }));
    placesMock.mockReset().mockResolvedValue({ channels: [], direct_messages: [] });
    peopleMock.mockReset().mockResolvedValue({ people: [], page: 1, has_more: false });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    window.localStorage.clear();
  });

  it("lists the searches run, newest first, and not the pauses in typing", async () => {
    await render();
    await act(async () => input().focus());
    expect(recentList()).toBeNull();

    // A pause while typing searches but is not remembered
    await type("lau");
    await setValue("");
    expect(recentList()).toBeNull();

    await runSearch("launch plan");
    await runSearch("standup");

    expect(recents()).toEqual(["standup", "launch plan"]);
    // Kept on the device, for the next time the search opens
    expect(JSON.parse(window.localStorage.getItem("recentSearches:1:7")!)).toEqual(["standup", "launch plan"]);
  });

  it("remembers a search when a result is opened from it", async () => {
    await render();
    await type("launch");
    await act(async () => resultButtons()[0].click());
    await setValue("");

    await act(async () => input().focus());
    expect(recents()).toEqual(["launch"]);
  });

  it("moves a search run again to the top, once, whatever its case and spacing", async () => {
    await render();
    await runSearch("launch");
    await runSearch("standup");
    await runSearch("  Launch ");

    expect(recents()).toEqual(["Launch", "standup"]);
  });

  it("keeps the 8 most recent", async () => {
    await render();
    for (let i = 1; i <= 9; i++) await runSearch(`search ${i}`);

    expect(recents()).toEqual(
      ["search 9", "search 8", "search 7", "search 6", "search 5", "search 4", "search 3", "search 2"]
    );
  });

  it("runs a recent search when tapped and shows its results", async () => {
    window.localStorage.setItem("recentSearches:1:7", JSON.stringify(["standup", "launch"]));
    await render();
    await act(async () => input().focus());

    await act(async () => recentButton("launch").click());
    await flush();

    expect(input().value).toBe("launch");
    expect(document.activeElement).toBe(input());
    // No typing pause for a search already run
    expect(searchMock).toHaveBeenCalledWith("launch");
    expect(recentList()).toBeNull();
    expect(resultButtons()[0].textContent).toContain("Launch moved to Monday");

    await setValue("");
    expect(recents()).toEqual(["launch", "standup"]);
  });

  it("forgets one search with its x, and all of them with Clear", async () => {
    await render();
    await runSearch("launch");
    await runSearch("standup");
    await runSearch("retro");

    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Forget search standup"]')!.click()
    );
    expect(recents()).toEqual(["retro", "launch"]);
    expect(document.activeElement).toBe(input());

    await act(async () =>
      container.querySelector<HTMLButtonElement>('button[aria-label="Clear recent searches"]')!.click()
    );
    expect(recentList()).toBeNull();
    expect(window.localStorage.getItem("recentSearches:1:7")).toBeNull();
    // The shortcuts stay
    expect(shortcuts()).not.toBeNull();
  });

  it("keeps each organization's searches apart", async () => {
    await render(7);
    await runSearch("launch");

    await render(8);
    await act(async () => input().focus());
    expect(recentList()).toBeNull();
    await runSearch("budget");
    expect(recents()).toEqual(["budget"]);

    await render(7);
    await act(async () => input().focus());
    expect(recents()).toEqual(["launch"]);
  });

  it("shows the shortcut chips for an empty box only", async () => {
    await render();
    await act(async () => input().focus());

    expect(Array.from(shortcuts()!.querySelectorAll("button")).map((button) => button.textContent)).toEqual(
      ["from:", "in:", "has:link", "has:file", "is:thread", "before:"]
    );

    await setValue("l");
    expect(shortcuts()).toBeNull();
  });

  it("tapping a chip types its filter into the box, keeping it focused", async () => {
    await render();
    await act(async () => input().focus());

    await act(async () => chip("has:link").click());
    await act(async () => { await new Promise((r) => requestAnimationFrame(r)); });
    expect(input().value).toBe("has:link ");
    expect(document.activeElement).toBe(input());
    expect(input().selectionStart).toBe("has:link ".length);

    // A filter that takes a value gets it typed straight after
    await setValue("");
    await act(async () => chip("from:").click());
    expect(input().value).toBe("from:");
    expect(document.activeElement).toBe(input());
  });
});
