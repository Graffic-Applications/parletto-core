/**
 * PCORE-714: a page whose server was redeployed with another build offers a
 * reload. The build comes from any API response's X-Parletto-Build header or
 * from GET /api/v1/version when the app comes back to the foreground; the
 * toast shows once per build, closing it hides it until a later build, and
 * nothing reloads until Reload is tapped.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { UpdateNotifier } from "../../../app/javascript/react/components/layout/UpdateNotifier";
import { reloadPage } from "../../../app/javascript/react/lib/utils/fullPageLoad";
import { api } from "../../../app/javascript/react/lib/api";
import {
  noteServerBuild,
  resetAppBuildForTests,
} from "../../../app/javascript/react/lib/utils/appBuild";
import {
  UPDATE_CHECK_MIN_INTERVAL_MS,
  UPDATE_POLL_INTERVAL_MS,
} from "../../../app/javascript/react/lib/hooks/useUpdateAvailable";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("sonner", () => ({ toast: jest.fn() }));
jest.mock("../../../app/javascript/react/lib/utils/fullPageLoad", () => ({
  reloadPage: jest.fn(),
  loadPage: jest.fn(),
}));

const mockToast = toast as unknown as jest.Mock;

interface ToastOptions {
  id: string;
  duration: number;
  action: { label: string; onClick: () => void };
  onDismiss: () => void;
}

const setVisibility = (state: string) => {
  (document as unknown as { visibilityState: string }).visibilityState = state;
};

// jsdom has no Response
const jsonResponse = (build: string | null, body: unknown = {}) => {
  const headers: Record<string, string> = {
    "content-type": "application/json",
    ...(build ? { "x-parletto-build": build } : {}),
  };
  return {
    ok: true,
    status: 200,
    headers: { get: (name: string) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  };
};

describe("UpdateNotifier", () => {
  let container: HTMLDivElement;
  let root: Root;
  let meta: HTMLMetaElement;
  let fetchMock: jest.Mock;
  const originalFetch = global.fetch;

  beforeEach(() => {
    jest.useFakeTimers();
    resetAppBuildForTests();
    meta = document.createElement("meta");
    meta.name = "parletto-build";
    meta.content = "0.1.19+unreleased (aaaaaaa)";
    document.head.appendChild(meta);
    fetchMock = jest.fn(async () => jsonResponse("0.1.19+unreleased (aaaaaaa)"));
    global.fetch = fetchMock as unknown as typeof fetch;
    setVisibility("visible");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    meta.remove();
    global.fetch = originalFetch;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  const render = () => act(() => root.render(<UpdateNotifier />));
  const lastOptions = () => mockToast.mock.calls.at(-1)![1] as ToastOptions;
  const comeBack = async () => {
    setVisibility("hidden");
    document.dispatchEvent(new Event("visibilitychange"));
    act(() => jest.advanceTimersByTime(UPDATE_CHECK_MIN_INTERVAL_MS));
    setVisibility("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
  };

  it("shows nothing while the server runs the page's build", async () => {
    render();
    await act(() => api.get("/api/v1/channels"));
    await comeBack();
    expect(fetchMock).toHaveBeenCalledWith("/api/v1/version", expect.anything());
    expect(mockToast).not.toHaveBeenCalled();
  });

  it("offers a reload when an API response carries another build", async () => {
    render();
    fetchMock.mockImplementation(async () => jsonResponse("0.1.19+unreleased (bbbbbbb)"));
    await act(() => api.get("/api/v1/channels"));

    expect(mockToast).toHaveBeenCalledTimes(1);
    expect(mockToast.mock.calls[0][0]).toBe("Parletto was updated");
    expect(lastOptions()).toMatchObject({ id: "parletto-update", duration: Infinity });
    expect(lastOptions().action.label).toBe("Reload");
    // Never by itself
    expect(reloadPage).not.toHaveBeenCalled();

    lastOptions().action.onClick();
    expect(reloadPage).toHaveBeenCalledTimes(1);
  });

  it("asks the server when the app comes back to the foreground", async () => {
    render();
    fetchMock.mockImplementation(async () => jsonResponse("0.1.20 (ccccccc)"));
    await comeBack();

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/version",
      expect.objectContaining({ cache: "no-store" })
    );
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it("asks again on a slow poll while in view", async () => {
    render();
    fetchMock.mockImplementation(async () => jsonResponse("0.1.20 (ccccccc)"));
    await act(async () => {
      jest.advanceTimersByTime(UPDATE_POLL_INTERVAL_MS);
    });
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it("shows once per build, not on every response", async () => {
    render();
    fetchMock.mockImplementation(async () => jsonResponse("0.1.20 (ccccccc)"));
    await act(() => api.get("/api/v1/channels"));
    await act(() => api.get("/api/v1/channels"));
    await comeBack();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });

  it("stays closed until a later build", async () => {
    render();
    act(() => noteServerBuild("0.1.20 (ccccccc)"));
    act(() => lastOptions().onDismiss());
    act(() => noteServerBuild("0.1.20 (ccccccc)"));
    expect(mockToast).toHaveBeenCalledTimes(1);

    act(() => noteServerBuild("0.1.21 (ddddddd)"));
    expect(mockToast).toHaveBeenCalledTimes(2);
  });

  it("ignores responses without a build and pages without the tag", async () => {
    render();
    fetchMock.mockImplementation(async () => jsonResponse(null));
    await act(() => api.get("/api/v1/channels"));
    meta.remove();
    act(() => noteServerBuild("0.1.20 (ccccccc)"));
    expect(mockToast).not.toHaveBeenCalled();
  });

  it("shows a build seen before it mounted", () => {
    act(() => noteServerBuild("0.1.20 (ccccccc)"));
    render();
    expect(mockToast).toHaveBeenCalledTimes(1);
  });
});
