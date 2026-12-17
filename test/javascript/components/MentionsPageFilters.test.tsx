/**
 * The mentions page has All / Mentions / Reactions filters, like Slack's
 * Activity tab. Mentions is the default; a reaction row shows the emoji, who
 * reacted, the channel and an excerpt of your message, and links to it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MentionsPage } from "../../../app/javascript/react/components/pages/MentionsPage";
import { activityService, ActivityItem } from "../../../app/javascript/react/lib/services/activity";

jest.mock("../../../app/javascript/react/lib/services/activity", () => ({
  activityService: { list: jest.fn() },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, name: "Me", notification_keywords: [] } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const listMock = activityService.list as jest.Mock;

const mention: ActivityItem = {
  kind: "mention",
  id: 1,
  created_at: "2026-12-01T10:00:00Z",
  user: { id: 2, name: "Bea" },
  message: {
    id: 11,
    thread_root_id: null,
    content: "Hey Me, look",
    created_at: "2026-12-01T10:00:00Z",
    channel: { id: 3, name: "general", kind: "public_channel" },
  },
};

const reaction: ActivityItem = {
  kind: "reaction",
  id: 5,
  created_at: "2026-12-02T10:00:00Z",
  emoji: "🎉",
  user: { id: 4, name: "Rex" },
  message: {
    id: 20,
    thread_root_id: 18,
    content: "Shipped the release",
    created_at: "2026-12-01T09:00:00Z",
    channel: { id: 6, name: "Bea", kind: "direct_message" },
  },
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

let search = "";
const LocationProbe = () => {
  search = useLocation().search;
  return null;
};

describe("MentionsPage filters", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (entry = "/organizations/7/mentions") => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/mentions"
              element={<><MentionsPage /><LocationProbe /></>}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const filterButton = (label: string) =>
    Array.from(container.querySelectorAll<HTMLButtonElement>("[role='group'] button")).find(
      (b) => b.textContent === label
    )!;
  const rows = () => Array.from(container.querySelectorAll<HTMLAnchorElement>("a[data-activity-kind]"));

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    listMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("opens on Mentions and switches to Reactions and All", async () => {
    listMock.mockImplementation(async (type: string) => ({
      items: type === "mentions" ? [mention] : type === "reactions" ? [reaction] : [reaction, mention],
      has_more: false,
      next_before: null,
    }));
    await render();

    expect(listMock).toHaveBeenLastCalledWith("mentions");
    expect(filterButton("Mentions").getAttribute("aria-pressed")).toBe("true");
    expect(rows().map((a) => a.dataset.activityKind)).toEqual(["mention"]);

    await act(async () => filterButton("Reactions").click());
    await flush();

    expect(listMock).toHaveBeenLastCalledWith("reactions");
    expect(search).toBe("?filter=reactions");
    expect(filterButton("Reactions").getAttribute("aria-pressed")).toBe("true");
    expect(filterButton("Mentions").getAttribute("aria-pressed")).toBe("false");
    const [row] = rows();
    expect(rows()).toHaveLength(1);
    expect(row.textContent).toContain("🎉");
    expect(row.textContent).toContain("Rex");
    expect(row.textContent).toContain("reacted to your message in");
    expect(row.textContent).toContain("@Bea");
    expect(row.textContent).toContain("Shipped the release");
    expect(row.getAttribute("href")).toBe("/organizations/7/channels/6/threads/18?message=20");

    await act(async () => filterButton("All").click());
    await flush();

    expect(listMock).toHaveBeenLastCalledWith("all");
    expect(rows().map((a) => a.dataset.activityKind)).toEqual(["reaction", "mention"]);

    await act(async () => filterButton("Mentions").click());
    await flush();
    expect(search).toBe("");
    expect(rows().map((a) => a.dataset.activityKind)).toEqual(["mention"]);
  });

  it("opens on the filter in the URL and says when there are no reactions", async () => {
    listMock.mockResolvedValue({ items: [], has_more: false, next_before: null });
    await render("/organizations/7/mentions?filter=reactions");

    expect(listMock).toHaveBeenCalledWith("reactions");
    expect(filterButton("Reactions").getAttribute("aria-pressed")).toBe("true");
    expect(container.textContent).toContain("No reactions yet");
  });

  it("drops an older page that arrives after the filter changed", async () => {
    let resolveOlder: (value: unknown) => void = () => {};
    listMock.mockImplementation((type: string, before?: string) => {
      if (before) return new Promise((resolve) => { resolveOlder = resolve; });
      return Promise.resolve(
        type === "mentions"
          ? { items: [mention], has_more: true, next_before: "cursor-1" }
          : { items: [reaction], has_more: false, next_before: null }
      );
    });
    await render();

    const loadOlder = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Load older")!;
    await act(async () => loadOlder.click());
    await act(async () => filterButton("Reactions").click());
    await flush();
    await act(async () => resolveOlder({ items: [{ ...mention, id: 99 }], has_more: false, next_before: null }));
    await flush();

    expect(rows().map((a) => a.dataset.activityKind)).toEqual(["reaction"]);
  });
});
