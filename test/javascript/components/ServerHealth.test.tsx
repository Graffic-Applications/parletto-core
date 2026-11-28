/**
 * Organization settings → Server health lists parletto:doctor's checks with a
 * status dot, links warnings and failures to the docs, and runs them again.
 * Below them, the feedback people sent, newest first, 50 at a time.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsServerHealthPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsServerHealthPage";
import { serverHealthService } from "../../../app/javascript/react/lib/services/serverHealth";
import { feedbackService } from "../../../app/javascript/react/lib/services/feedback";
import { FeedbackItem, ServerHealth } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/serverHealth", () => ({
  serverHealthService: { get: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/lib/services/feedback", () => ({
  feedbackService: { list: jest.fn() },
}));

const getMock = serverHealthService.get as jest.Mock;
const listFeedbackMock = feedbackService.list as jest.Mock;

const feedbackItem = (id: number, overrides: Partial<FeedbackItem> = {}): FeedbackItem => ({
  id,
  body: `Feedback ${id}`,
  page_url: "https://chat.example.com/organizations/7/channels/3",
  app_version: "0.1.3+unreleased",
  revision: "9f9baa1",
  user_agent: "Mozilla/5.0",
  user: { id: 5, name: "Ada Lovelace", email: "ada@example.com" },
  organization: { id: 7, name: "Acme" },
  created_at: new Date().toISOString(),
  ...overrides,
});

const MAIL_DOCS = "https://github.com/Graffic-Applications/parletto-core/blob/main/DEPLOYMENT.md#email-smtp";
const JOBS_DOCS = "https://github.com/Graffic-Applications/parletto-core/blob/main/DEPLOYMENT.md#background-jobs-required";

const health = (overrides: Partial<ServerHealth> = {}): ServerHealth => ({
  version: "0.1.3",
  revision: "abc1234",
  checked_at: new Date().toISOString(),
  checks: [
    { status: "ok", name: "Version", message: "This runs 0.1.3 (abc1234), the latest release.", docs_url: "https://example.com/upgrading" },
    { status: "warn", name: "Mail", message: "SMTP is not configured.", docs_url: MAIL_DOCS },
    { status: "fail", name: "Jobs", message: "No Solid Queue worker has checked in.", docs_url: JOBS_DOCS },
    { status: "warn", name: "Disk space", message: "Only 500 MB free.", docs_url: null },
  ],
  ...overrides,
});

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

describe("OrganizationSettingsServerHealthPage", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async () => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/7/settings/health"]}>
          <Routes>
            <Route
              path="/organizations/:organizationId/settings/health"
              element={<OrganizationSettingsServerHealthPage />}
            />
          </Routes>
        </MemoryRouter>
      );
    });
    await flush();
  };

  const rows = () => Array.from(container.querySelectorAll("ul[aria-label='Checks'] li"));
  const row = (name: string) => rows().find((li) => li.querySelector(".font-medium")?.textContent === name)!;
  const dot = (name: string) => row(name).querySelector("[role='img']")!;
  const fixLink = (name: string) =>
    Array.from(row(name).querySelectorAll("a")).find((a) => a.textContent === "How to fix");
  const runAgainButton = () =>
    Array.from(container.querySelectorAll("button")).find((b) => /checks/.test(b.textContent || ""))!;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    getMock.mockReset();
    listFeedbackMock.mockReset();
    listFeedbackMock.mockResolvedValue({ feedback: [], page: 1, per_page: 50, has_more: false });
    jest.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  it("shows the version, when it checked, and one row per check with its status dot", async () => {
    getMock.mockResolvedValueOnce(health());
    await render();

    expect(getMock).toHaveBeenCalledWith(false);
    expect(container.textContent).toContain("Parletto v0.1.3 (abc1234)");
    expect(container.textContent).toContain("Checked just now");
    expect(rows()).toHaveLength(4);
    expect(dot("Version").getAttribute("aria-label")).toBe("OK");
    expect(dot("Version").className).toContain("bg-green-500");
    expect(dot("Mail").getAttribute("aria-label")).toBe("Warning");
    expect(dot("Mail").className).toContain("bg-amber-500");
    expect(dot("Jobs").getAttribute("aria-label")).toBe("Failed");
    expect(dot("Jobs").className).toContain("bg-red-500");
    expect(row("Mail").textContent).toContain("SMTP is not configured.");
  });

  it("links warnings and failures to the docs, and not checks that passed or have no docs", async () => {
    getMock.mockResolvedValueOnce(health());
    await render();

    expect(fixLink("Mail")!.getAttribute("href")).toBe(MAIL_DOCS);
    expect(fixLink("Mail")!.getAttribute("target")).toBe("_blank");
    expect(fixLink("Jobs")!.getAttribute("href")).toBe(JOBS_DOCS);
    expect(fixLink("Version")).toBeUndefined();
    expect(fixLink("Disk space")).toBeUndefined();
  });

  it("says how long ago it checked", async () => {
    getMock.mockResolvedValueOnce(
      health({ checked_at: new Date(Date.now() - 10 * 60_000).toISOString(), revision: null })
    );
    await render();

    expect(container.textContent).toContain("Parletto v0.1.3·");
    expect(container.textContent).toContain("Checked 10 minutes ago");
  });

  it("runs the checks again, asking GitHub again, and shows the new results", async () => {
    getMock.mockResolvedValueOnce(health());
    await render();

    getMock.mockResolvedValueOnce(
      health({ checks: [{ status: "ok", name: "Mail", message: "SMTP server smtp.example.net:587.", docs_url: MAIL_DOCS }] })
    );
    await act(async () => runAgainButton().click());
    await flush();

    expect(getMock).toHaveBeenCalledTimes(2);
    expect(getMock).toHaveBeenLastCalledWith(true);
    expect(rows()).toHaveLength(1);
    expect(dot("Mail").getAttribute("aria-label")).toBe("OK");
    expect(fixLink("Mail")).toBeUndefined();
    expect(runAgainButton().textContent).toBe("Run checks again");
  });

  it("shows an error when the checks can't be loaded", async () => {
    getMock.mockRejectedValueOnce(new Error("boom"));
    await render();

    expect(container.textContent).toContain("Failed to run the checks. Please try again.");
    expect(rows()).toHaveLength(0);
  });

  it("shows a loading state while the checks run", async () => {
    getMock.mockReturnValueOnce(new Promise(() => {}));
    await render();

    expect(container.textContent).toContain("Running checks...");
  });

  const feedbackRows = () => Array.from(container.querySelectorAll("ul[aria-label='Feedback'] li"));

  it("lists the feedback below the checks: who, organization, when, page, version and body", async () => {
    getMock.mockResolvedValueOnce(health());
    listFeedbackMock.mockResolvedValueOnce({
      feedback: [
        feedbackItem(2, { body: "Dark mode, please.\nThanks!" }),
        feedbackItem(1, { organization: null, page_url: null, app_version: null, revision: null }),
      ],
      page: 1,
      per_page: 50,
      has_more: false,
    });
    await render();

    expect(listFeedbackMock).toHaveBeenCalledWith(1);
    expect(container.querySelector("#feedback-heading")!.textContent).toBe("Feedback");
    expect(feedbackRows()).toHaveLength(2);
    const [newest, oldest] = feedbackRows();
    expect(newest.textContent).toContain("Ada Lovelace");
    expect(newest.textContent).toContain("ada@example.com");
    expect(newest.textContent).toContain("in Acme");
    expect(newest.querySelector("time")!.getAttribute("dateTime")).toBeTruthy();
    expect(newest.querySelector("p")!.textContent).toBe("Dark mode, please.\nThanks!");
    expect(newest.querySelector("a")!.getAttribute("href")).toBe(
      "https://chat.example.com/organizations/7/channels/3"
    );
    expect(newest.textContent).toContain("v0.1.3+unreleased (9f9baa1)");
    expect(newest.textContent).not.toContain("Mozilla");
    expect(oldest.textContent).not.toContain(" in ");
    expect(oldest.querySelector("a")).toBeNull();
    expect(container.textContent).not.toContain("Show older feedback");
  });

  it("loads older feedback 50 at a time", async () => {
    getMock.mockResolvedValueOnce(health());
    listFeedbackMock.mockResolvedValueOnce({ feedback: [feedbackItem(3)], page: 1, per_page: 50, has_more: true });
    await render();

    listFeedbackMock.mockResolvedValueOnce({ feedback: [feedbackItem(2)], page: 2, per_page: 50, has_more: false });
    const older = Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Show older feedback")!;
    await act(async () => older.click());
    await flush();

    expect(listFeedbackMock).toHaveBeenLastCalledWith(2);
    expect(feedbackRows().map((li) => li.querySelector("p")!.textContent)).toEqual(["Feedback 3", "Feedback 2"]);
    expect(container.textContent).not.toContain("Show older feedback");
  });

  it("says when there is no feedback yet", async () => {
    getMock.mockResolvedValueOnce(health());
    await render();

    expect(container.textContent).toContain("No feedback yet.");
  });
});
