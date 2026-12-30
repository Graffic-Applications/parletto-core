/**
 * logged-out visitors on /login and /signup must not request the
 * current user (it can only 401) or log "Failed to fetch current user".
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import {
  AuthProvider,
  USER_REREAD_INTERVAL_MS,
  useAuth,
} from "../../../app/javascript/react/contexts/AuthContext";
import { usersService } from "../../../app/javascript/react/lib/services/users";
import { ApiError } from "../../../app/javascript/react/lib/api";
import { UNAUTHORIZED_EVENT } from "../../../app/javascript/react/lib/utils/signedOut";
import {
  cacheOrganizations,
  cacheUser,
  readCachedOrganizations,
  readCachedUser,
} from "../../../app/javascript/react/lib/utils/organizationCache";
import type { Organization, User } from "../../../app/javascript/react/types";
import { registerOfflineShell } from "../../../app/javascript/react/lib/utils/offlineShell";

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { current: jest.fn(), update: jest.fn() },
}));

// Never the host's zone
jest.mock("../../../app/javascript/react/lib/utils/localTime", () => ({
  browserTimeZone: () => "Asia/Tokyo",
}));

jest.mock("../../../app/javascript/react/lib/services/assetAuth", () => ({
  assetAuthService: { issueAssetCookie: jest.fn().mockResolvedValue(false) },
}));

jest.mock("../../../app/javascript/react/lib/utils/offlineShell", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/offlineShell"),
  registerOfflineShell: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let refreshUser: (() => Promise<void>) | null = null;

const Probe = () => {
  const { user, loading, refreshUser: refresh } = useAuth();
  refreshUser = refresh;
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
    delete document.body.dataset.userId;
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

  // PCORE-892: the sign-in pages sign in with fetch and go on without a
  // page load, so the app's offline shell starts here
  it("registers the offline shell once when someone signs in on a page served signed out", async () => {
    document.body.dataset.loggedIn = "false";
    (registerOfflineShell as jest.Mock).mockClear();
    await render();
    expect(registerOfflineShell).not.toHaveBeenCalled();

    current.mockResolvedValue({ user: { id: 1, name: "Ana" } });
    await act(async () => {
      await refreshUser!();
    });
    await act(async () => {
      await refreshUser!();
    });

    expect(state()).toBe("Ana");
    expect(registerOfflineShell).toHaveBeenCalledTimes(1);
    expect(registerOfflineShell).toHaveBeenCalledWith({ signedInHere: true });
  });

  it("leaves a page served signed in to the entry point's registration", async () => {
    document.body.dataset.loggedIn = "true";
    (registerOfflineShell as jest.Mock).mockClear();
    current.mockResolvedValue({ user: { id: 1, name: "Ana" } });

    await render();

    expect(registerOfflineShell).not.toHaveBeenCalled();
  });

  it("loads the user when the page was served with a session", async () => {
    document.body.dataset.loggedIn = "true";
    current.mockResolvedValue({ user: { id: 1, name: "Ana" } });

    await render();

    expect(current).toHaveBeenCalledTimes(1);
    expect(state()).toBe("Ana");
  });

  // PCORE-843: a skin tone (or theme) picked in another tab or on another
  // device applies when this tab is back in front
  it("reads the user again on focus, at most every 30 seconds", async () => {
    document.body.dataset.loggedIn = "true";
    const now = jest.spyOn(Date, "now").mockReturnValue(1_000_000);
    try {
      current.mockResolvedValue({ user: { id: 1, name: "Ana", skin_tone: "neutral" } });
      await render();
      expect(current).toHaveBeenCalledTimes(1);

      // Just loaded: nothing to read again
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(current).toHaveBeenCalledTimes(1);

      now.mockReturnValue(1_000_000 + USER_REREAD_INTERVAL_MS);
      current.mockResolvedValue({ user: { id: 1, name: "Ana B", skin_tone: "1f3fd" } });
      await act(async () => {
        window.dispatchEvent(new Event("focus"));
      });
      expect(current).toHaveBeenCalledTimes(2);
      expect(state()).toBe("Ana B");

      // The focus and visibilitychange of the same return count once
      await act(async () => {
        document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(current).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  // PCORE-650: the organizations cache never outlives the session
  describe("organizations cache", () => {
    beforeEach(() => window.localStorage.clear());

    it("is cleared for everyone on a page served without a session", async () => {
      document.body.dataset.loggedIn = "false";
      cacheOrganizations(1, [{ id: 3, name: "Acme" } as Organization], 3);

      await render();

      expect(readCachedOrganizations(1)).toBeNull();
    });

    it("drops the user's cache on a 401", async () => {
      document.body.dataset.loggedIn = "true";
      current.mockResolvedValue({ user: { id: 1, name: "Ana" } });
      // Still signed in: the session check answers 200
      global.fetch = jest.fn().mockResolvedValue({ status: 200 }) as unknown as typeof fetch;
      await render();
      cacheOrganizations(1, [{ id: 3, name: "Acme" } as Organization], 3);

      await act(async () => {
        window.dispatchEvent(new CustomEvent(UNAUTHORIZED_EVENT));
      });

      expect(readCachedOrganizations(1)).toBeNull();
    });
  });

  // PCORE-654: the layout names the user, and the app opens from their cache
  describe("launch from the cache", () => {
    const ana = { id: 1, name: "Ana", time_zone: "Europe/Berlin" } as User;
    // Resolve the background check by hand, to see the first frame
    let answer: (value: unknown) => void;
    let fail: (error: unknown) => void;

    beforeEach(() => {
      window.localStorage.clear();
      document.body.dataset.loggedIn = "true";
      current.mockImplementation(
        () =>
          new Promise((resolve, reject) => {
            answer = resolve;
            fail = reject;
          }),
      );
    });

    it("draws the cached user at once and lets the server's answer win", async () => {
      document.body.dataset.userId = "1";
      cacheUser(ana);

      await render();

      expect(state()).toBe("Ana");
      expect(current).toHaveBeenCalledTimes(1);

      await act(async () => answer({ user: { ...ana, name: "Ana B." } }));

      expect(state()).toBe("Ana B.");
      expect(readCachedUser(1)?.name).toBe("Ana B.");
    });

    it("signs out on a 401 from the background check and drops the cache", async () => {
      document.body.dataset.userId = "1";
      cacheUser(ana);
      cacheOrganizations(1, [{ id: 3, name: "Acme" } as Organization], 3);
      // The session check that follows the 401 lands on the sign-in page
      global.fetch = jest.fn().mockResolvedValue({ status: 401 }) as unknown as typeof fetch;
      await render();
      expect(state()).toBe("Ana");

      await act(async () =>
        fail(new ApiError("Please log in to access this page.", 401, null)),
      );

      expect(state()).toBe("logged-out");
      expect(readCachedUser(1)).toBeNull();
      expect(readCachedOrganizations(1)).toBeNull();
    });

    it("keeps the cached user when the server can't be reached", async () => {
      document.body.dataset.userId = "1";
      cacheUser(ana);
      await render();

      await act(async () => fail(new TypeError("Failed to fetch")));

      expect(state()).toBe("Ana");
    });

    it("never draws another user's cache", async () => {
      document.body.dataset.userId = "2";
      cacheUser(ana);

      await render();

      expect(state()).toBe("loading");
      await act(async () => answer({ user: { id: 2, name: "Bea", time_zone: "Europe/Berlin" } }));
      expect(state()).toBe("Bea");
      // Saving Bea's drops Ana's
      expect(readCachedUser(1)).toBeNull();
    });

    it("waits for the server when nothing is cached", async () => {
      document.body.dataset.userId = "1";

      await render();

      expect(state()).toBe("loading");
    });

    it("never draws the cache on a page served without a session", async () => {
      document.body.dataset.loggedIn = "false";
      cacheUser(ana);

      await render();

      expect(state()).toBe("logged-out");
      expect(readCachedUser(1)).toBeNull();
    });
  });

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
