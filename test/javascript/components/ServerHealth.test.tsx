/**
 * Organization settings → Server health lists parletto:doctor's checks with a
 * status dot, links warnings and failures to the docs, and runs them again.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { OrganizationSettingsServerHealthPage } from "../../../app/javascript/react/components/pages/OrganizationSettingsServerHealthPage";
import { serverHealthService } from "../../../app/javascript/react/lib/services/serverHealth";
import { ServerHealth } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/services/serverHealth", () => ({
  serverHealthService: { get: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const getMock = serverHealthService.get as jest.Mock;

const MAIL_DOCS = "https://github.com/grafficmedia/parletto-core/blob/main/DEPLOYMENT.md#email-smtp";
const JOBS_DOCS = "https://github.com/grafficmedia/parletto-core/blob/main/DEPLOYMENT.md#background-jobs-required";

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
});
