/**
 * The mentions page shows the newest 50 and a "Load older" button
 * that fetches the next page with the `before` cursor until the list is exhausted.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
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

const mention = (id: number): ActivityItem => ({
  kind: "mention",
  id,
  created_at: new Date().toISOString(),
  user: { id: 2, name: "Bea" },
  message: {
    id: 1000 + id,
    thread_root_id: null,
    content: `Mention number ${id}`,
    created_at: new Date().toISOString(),
    channel: { id: 3, name: "general", kind: "public_channel" },
  },
});

const range = (from: number, to: number) =>
  Array.from({ length: from - to + 1 }, (_, i) => mention(from - i));

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("MentionsPage load older", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/mentions"]}>
          <Routes>
            <Route path="/organizations/:organizationId/mentions" element={<MentionsPage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const loadOlderButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) => /Load older|Loading/.test(b.textContent || ""));
  const rows = () => container.querySelectorAll("a[href*='?message=']");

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

  it("loads older pages with the cursor until the list is exhausted", async () => {
    listMock
      .mockResolvedValueOnce({ items: range(60, 11), has_more: true, next_before: "cursor-1" })
      .mockResolvedValueOnce({ items: range(10, 1), has_more: false, next_before: null });
    await render();

    expect(listMock).toHaveBeenCalledWith("mentions");
    expect(rows()).toHaveLength(50);
    expect(loadOlderButton()!.textContent).toBe("Load older");

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(listMock).toHaveBeenLastCalledWith("mentions", "cursor-1");
    expect(rows()).toHaveLength(60);
    expect(container.textContent).toContain("Mention number 1");
    expect(loadOlderButton()).toBeUndefined();
  });

  it("does not show the button when everything fits on one page", async () => {
    listMock.mockResolvedValueOnce({ items: range(3, 1), has_more: false, next_before: null });
    await render();

    expect(rows()).toHaveLength(3);
    expect(loadOlderButton()).toBeUndefined();
  });

  it("keeps the button after a failed load so it can be retried", async () => {
    const consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    listMock
      .mockResolvedValueOnce({ items: range(60, 11), has_more: true, next_before: "cursor-1" })
      .mockRejectedValueOnce(new Error("boom"));
    await render();

    await act(async () => loadOlderButton()!.click());
    await flush();

    expect(rows()).toHaveLength(50);
    expect(loadOlderButton()!.textContent).toBe("Load older");
    expect(loadOlderButton()!.disabled).toBe(false);
    consoleError.mockRestore();
  });
});
