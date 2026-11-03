/**
 * PCORE-256: Organization settings → Insights shows active members, messages,
 * new members and the top channels for the last 7 days, or 30 on request.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsInsightsPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsInsightsPage";
import { insightsService } from "../../../app/javascript/react/lib/services/insights";
import { Insights } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/insights", () => ({
  insightsService: { get: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMock = insightsService.get as jest.Mock;

const insights: Insights = {
  generated_at: new Date().toISOString(),
  member_count: 8,
  windows: [
    {
      days: 7,
      active_members: 2,
      messages: 12,
      new_members: 1,
      top_channels: [
        { id: 1, name: "launch", private: false, messages: 11 },
        { id: 2, name: "secret", private: true, messages: 1 },
        { id: 3, name: "random", private: false, messages: 0 },
      ],
    },
    {
      days: 30,
      active_members: 6,
      messages: 1500,
      new_members: 3,
      top_channels: [{ id: 3, name: "random", private: false, messages: 1500 }],
    },
  ],
};

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("OrganizationSettingsInsightsPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/insights"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/insights"
              element={<OrganizationSettingsInsightsPage />}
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
  const periodButton = (days: number) =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === `Last ${days} days`)!;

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

  it("shows the last 7 days, then the last 30 on request", async () => {
    getMock.mockResolvedValueOnce(insights);
    await render();

    expect(container.textContent).toContain("which channels have gone quiet");
    expect(periodButton(7).getAttribute("aria-pressed")).toBe("true");
    expect(stat("Active members")).toContain("2 of 8");
    expect(stat("Active members")).toContain("25% of members posted");
    expect(stat("Messages posted")).toContain("12");
    expect(stat("New members")).toContain("1");
    expect(channels()).toEqual([
      "#launch11 messages",
      "🔒secret1 message",
      "#random0 messages",
    ]);

    await act(async () => periodButton(30).click());

    expect(periodButton(30).getAttribute("aria-pressed")).toBe("true");
    expect(periodButton(7).getAttribute("aria-pressed")).toBe("false");
    expect(stat("Active members")).toContain("6 of 8");
    expect(stat("Messages posted")).toContain((1500).toLocaleString());
    expect(stat("New members")).toContain("3");
    expect(channels()).toEqual([`#random${(1500).toLocaleString()} messages`]);
    expect(getMock).toHaveBeenCalledTimes(1);
  });

  it("says so when there are no channels", async () => {
    getMock.mockResolvedValueOnce({
      ...insights,
      windows: insights.windows.map((w) => ({ ...w, top_channels: [] })),
    });
    await render();

    expect(container.textContent).toContain("No channels yet.");
  });

  it("shows an error when loading fails", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    getMock.mockRejectedValueOnce(new Error("boom"));
    await render();

    expect(container.textContent).toContain("Failed to load insights. Please try again.");
  });
});
