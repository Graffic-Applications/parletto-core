/**
 * PCORE-116: logged-out visitors on /login and /signup must not request the
 * current user (it can only 401) or log "Failed to fetch current user".
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { AuthProvider, useAuth } from "../../../app/javascript/react/contexts/AuthContext";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { current: jest.fn(), update: jest.fn() },
}));

// Never the host's zone (PCORE-240)
jest.mock("../../../app/javascript/react/lib/utils/localTime", () => ({
  browserTimeZone: () => "Asia/Tokyo",
}));

jest.mock("../../../app/javascript/react/lib/services/assetAuth", () => ({
  assetAuthService: { issueAssetCookie: jest.fn().mockResolvedValue(false) },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const Probe = () => {
  const { user, loading } = useAuth();
  return <div data-testid="state">{loading ? "loading" : user ? user.name : "logged-out"}</div>;
};

describe("AuthProvider", () => {
  let container: HTMLDivElement;
  let root: Root;
  let consoleError: jest.SpyInstance;
  const current = usersService.current as jest.Mock;

  const render = async () => {
    await act(async () => {
      root.render(
        <AuthProvider>
          <Probe />
        </AuthProvider>,
      );
    });
  };

  const state = () => container.querySelector('[data-testid="state"]')!.textContent;

  beforeEach(() => {
    current.mockReset();
    (usersService.update as jest.Mock).mockReset();
    consoleError = jest.spyOn(console, "error").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete document.body.dataset.loggedIn;
    consoleError.mockRestore();
  });

  it("skips the current user request when the page was served without a session", async () => {
    document.body.dataset.loggedIn = "false";

    await render();

    expect(current).not.toHaveBeenCalled();
    expect(state()).toBe("logged-out");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("treats a 401 from the current user request as logged out without a console error", async () => {
    current.mockRejectedValue(
      new ApiError("Please log in to access this page.", 401, { errors: ["Please log in to access this page."] }),
    );

    await render();

    expect(current).toHaveBeenCalledTimes(1);
    expect(state()).toBe("logged-out");
    expect(consoleError).not.toHaveBeenCalled();
  });

  it("still logs unexpected failures", async () => {
    current.mockRejectedValue(new ApiError("Server error", 500, null));

    await render();

    expect(state()).toBe("logged-out");
    expect(consoleError).toHaveBeenCalledWith("Failed to fetch current user:", expect.any(ApiError));
  });

  it("loads the user when the page was served with a session", async () => {
    document.body.dataset.loggedIn = "true";
    current.mockResolvedValue({ user: { id: 1, name: "Ana" } });

    await render();

    expect(current).toHaveBeenCalledTimes(1);
    expect(state()).toBe("Ana");
  });

  // PCORE-240
  describe("time zone", () => {
    const update = () => usersService.update as jest.Mock;
    const serverUser = (time_zone: string | null) => ({
      id: 1,
      name: "Ana",
      email: "ana@example.com",
      time_zone,
      created_at: "2026-10-29T10:00:00Z",
      updated_at: "2026-10-29T10:00:00Z",
    });

    it("saves the browser's zone silently when none is set", async () => {
      current.mockResolvedValue({ user: serverUser(null) });
      update().mockResolvedValue({ success: true, user: serverUser("Asia/Tokyo") });

      await render();

      expect(update()).toHaveBeenCalledTimes(1);
      expect(update()).toHaveBeenCalledWith({ time_zone: "Asia/Tokyo" });
    });

    it("leaves a saved zone alone", async () => {
      current.mockResolvedValue({ user: serverUser("Europe/Berlin") });

      await render();

      expect(state()).toBe("Ana");
      expect(update()).not.toHaveBeenCalled();
    });
  });
});
