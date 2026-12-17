/**
 * Organization settings → Analytics shows members active in 1, 7 and 30
 * days, messages per day as stacked bars (and a table), the top channels and
 * the files shared.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsAnalyticsPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsAnalyticsPage";
import { analyticsService } from "../../../app/javascript/react/lib/services/analytics";
import { OrganizationAnalytics } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/analytics", () => ({
  analyticsService: { get: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMock = analyticsService.get as jest.Mock;

const analytics: OrganizationAnalytics = {
  generated_at: "2026-12-17T12:00:00Z",
  days: 30,
  members: { total: 8, active: { "1": 2, "7": 4, "30": 6 }, new: { "7": 1, "30": 3 } },
  messages_per_day: [
    { date: "2026-12-15", public: 4, private: 0, dms: 1 },
    { date: "2026-12-16", public: 0, private: 0, dms: 0 },
    { date: "2026-12-17", public: 10, private: 2, dms: 3 },
  ],
  top_channels: [
    { id: 1, name: "launch", private: false, messages: 14 },
    { id: 2, name: "planning", private: true, messages: 1 },
  ],
  files: { shared: 1200, shared_recent: 5, bytes: 5 * 1024 * 1024 },
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("OrganizationSettingsAnalyticsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/analytics"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/analytics"
              element={<OrganizationSettingsAnalyticsPage />}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const stat = (label: string) =>
    Array.from(container.querySelectorAll("dt")).find((dt) => dt.textContent === label)!.parentElement!.textContent;
  const channels = () =>
    Array.from(container.querySelectorAll("ol[aria-label='Top channels'] li")).map((li) => li.textContent);
  const legend = () =>
    Array.from(container.querySelectorAll("ul[aria-label='Legend'] li")).map((li) => li.textContent);
  const bars = () => Array.from(container.querySelectorAll<HTMLElement>("[data-testid='analytics-day']"));

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    getMock.mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("shows members, messages per day, top channels and files", async () => {
    getMock.mockResolvedValueOnce(analytics);
    await render();

    expect(stat("Members")).toContain("8");
    expect(stat("Members")).toContain("3 joined in the last 30 days");
    expect(stat("Active today")).toContain("2 of 8");
    expect(stat("Active today")).toContain("25% posted or read");
    expect(stat("Active in 7 days")).toContain("4 of 8");
    expect(stat("Active in 30 days")).toContain("6 of 8");

    // Totals per kind over the period, next to their swatch
    expect(legend()).toEqual(["Public channels14", "Private channels2", "Direct messages4"]);
    // One bar per day, the busiest full height, a quiet day empty
    expect(bars()).toHaveLength(3);
    const heights = bars().map((bar) => (bar.firstElementChild as HTMLElement).style.height);
    expect(heights).toEqual(["33.33333333333333%", "0%", "100%"]);
    expect(bars()[2].firstElementChild!.children).toHaveLength(3);
    expect(bars()[0].firstElementChild!.children).toHaveLength(2);

    const rows = Array.from(container.querySelectorAll("table[aria-label='Messages per day'] tbody tr")).map(
      (tr) => Array.from(tr.querySelectorAll("td")).map((td) => td.textContent)
    );
    expect(rows[2]).toEqual(["2026-12-17", "10", "2", "3"]);

    expect(channels()).toEqual(["#launch14 messages", "🔒planning1 message"]);

    expect(stat("Files shared")).toContain((1200).toLocaleString());
    expect(stat("Files shared")).toContain("5 in the last 30 days");
    expect(stat("Storage used")).toContain("5.0 MB");
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it("shows the hovered day's split", async () => {
    getMock.mockResolvedValueOnce(analytics);
    await render();

    await act(async () => {
      bars()[2].dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
    expect(container.textContent).toContain("Public channels: 10 · Private channels: 2 · Direct messages: 3");
  });

  it("says so when no channel has messages", async () => {
    getMock.mockResolvedValueOnce({ ...analytics, top_channels: [] });
    await render();

    expect(container.textContent).toContain("No messages in channels yet.");
  });

  it("shows an error when loading fails", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    getMock.mockRejectedValueOnce(new Error("boom"));
    await render();

    expect(container.textContent).toContain("Failed to load analytics. Please try again.");
  });
});
