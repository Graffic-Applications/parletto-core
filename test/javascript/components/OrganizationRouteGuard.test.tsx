/**
 * PCORE-650: the app opens straight into an organization this device
 * already knows the user is in, instead of "Loading organization..." on
 * every launch, and still leaves one the server says they're not in.
 * PCORE-651: and leaves it when a refetched organizations list drops it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { toast } from "sonner";
import { OrganizationRouteGuard } from "../../../app/javascript/react/components/OrganizationRouteGuard";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import {
  cacheOrganizations,
  readCachedOrganizations,
} from "../../../app/javascript/react/lib/utils/organizationCache";
import type { Organization } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockUser = { id: 5, name: "Ana" };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

// OrganizationContext's list, as a push or a return to the foreground
// refetches it
const mockOrganizationState: {
  organizations: Organization[];
  fetchedAt: number | null;
} = { organizations: [], fetchedAt: null };
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => mockOrganizationState,
}));

// The organization this page's load or its own last switch left the
// session in
let mockPageChose: number | null = null;
jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  lastSwitchedOrganizationId: () => null,
  organizationThisPageChose: () => mockPageChose,
  organizationsService: { list: jest.fn(), switch: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { error: jest.fn() } }));

const org = (id: number, name: string) =>
  ({ id, name, created_at: "", updated_at: "" }) as Organization;
const alpha = org(1, "Alpha");
const beta = org(2, "Beta");

const list = organizationsService.list as jest.Mock;
const switchTo = organizationsService.switch as jest.Mock;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const Where = () => <div data-testid="path">{useLocation().pathname}</div>;

describe("OrganizationRouteGuard", () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = async (path: string) => {
    await act(async () => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <Where />
          <Routes>
            <Route
              path="/organizations/:organizationId/*"
              element={
                <OrganizationRouteGuard>
                  <div data-testid="page">page</div>
                </OrganizationRouteGuard>
              }
            />
            <Route
              path="*"
              element={
                <OrganizationRouteGuard>
                  <div data-testid="page">page</div>
                </OrganizationRouteGuard>
              }
            />
          </Routes>
        </MemoryRouter>,
      );
    });
  };

  const page = () => container.querySelector('[data-testid="page"]');
  const path = () => container.querySelector('[data-testid="path"]')!.textContent;
  const spinner = () => container.textContent!.includes("Loading organization...");

  beforeEach(() => {
    window.localStorage.clear();
    mockPageChose = null;
    mockOrganizationState.organizations = [];
    mockOrganizationState.fetchedAt = null;
    list.mockReset();
    switchTo.mockReset().mockResolvedValue({ success: true, last_channel_id: null });
    (toast.error as jest.Mock).mockReset();
    jest.spyOn(console, "error").mockImplementation(() => {});
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  it("shows the page at once from the cache and checks in the background", async () => {
    cacheOrganizations(5, [alpha, beta], 1);
    const pending = deferred<unknown>();
    list.mockReturnValue(pending.promise);

    await render("/organizations/1/channels/9");

    expect(page()).not.toBeNull();
    expect(spinner()).toBe(false);
    expect(list).toHaveBeenCalledTimes(1);

    await act(async () => {
      pending.resolve({ organizations: [alpha, beta], current_organization_id: 1 });
    });

    expect(page()).not.toBeNull();
    // The session is already there
    expect(switchTo).not.toHaveBeenCalled();
  });

  it("switches the session in the background when it is elsewhere", async () => {
    cacheOrganizations(5, [alpha, beta], 1);
    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 1 });
    const switching = deferred<unknown>();
    switchTo.mockReturnValue(switching.promise);

    await render("/organizations/2");

    expect(page()).not.toBeNull();
    expect(switchTo).toHaveBeenCalledWith(2);

    await act(async () => {
      switching.resolve({ success: true, last_channel_id: null });
    });
    expect(readCachedOrganizations(5)?.currentOrganizationId).toBe(2);
  });

  it("leaves the session to another tab that moved it after this page did", async () => {
    // This page's load put the session in Beta; another tab opened Alpha
    // since. The check here answers late (it runs again once
    // /users/current answers) and must not take it back (PCORE-820).
    mockPageChose = 2;
    cacheOrganizations(5, [alpha, beta], 2);
    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 1 });

    await render("/organizations/2/channels/9");

    expect(page()).not.toBeNull();
    expect(switchTo).not.toHaveBeenCalled();
  });

  it("switches back to an organization this page left for another", async () => {
    mockPageChose = 1;
    cacheOrganizations(5, [alpha, beta], 1);
    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 1 });

    await render("/organizations/2");

    expect(switchTo).toHaveBeenCalledWith(2);
  });

  it("waits for the check without a cache, and saves its answer", async () => {
    const pending = deferred<unknown>();
    list.mockReturnValue(pending.promise);

    await render("/organizations/1");

    expect(page()).toBeNull();
    expect(spinner()).toBe(true);

    await act(async () => {
      pending.resolve({ organizations: [alpha], current_organization_id: 1 });
    });

    expect(page()).not.toBeNull();
    expect(readCachedOrganizations(5)).toEqual({
      organizations: [alpha],
      currentOrganizationId: 1,
    });
  });

  it("never opens from another user's cache", async () => {
    cacheOrganizations(6, [alpha], 1);
    list.mockReturnValue(new Promise(() => {}));

    await render("/organizations/1");

    expect(page()).toBeNull();
    expect(spinner()).toBe(true);
  });

  it("waits for an organization the cache doesn't know", async () => {
    cacheOrganizations(5, [alpha], 1);
    list.mockReturnValue(new Promise(() => {}));

    await render("/organizations/2");

    expect(page()).toBeNull();
    expect(spinner()).toBe(true);
  });

  it("leaves an organization the user is no longer in, with the toast", async () => {
    cacheOrganizations(5, [alpha, beta], 2);
    const pending = deferred<unknown>();
    list.mockReturnValue(pending.promise);

    await render("/organizations/2/channels/9");
    expect(page()).not.toBeNull();

    await act(async () => {
      pending.resolve({ organizations: [alpha], current_organization_id: 1 });
    });

    expect(toast.error).toHaveBeenCalledWith(
      "You're no longer a member of that organization.",
      { id: "organization-not-a-member" },
    );
    expect(path()).toBe("/organizations/1");
    expect(readCachedOrganizations(5)?.organizations).toEqual([alpha]);
  });

  it("stays on the cached page when the check fails (offline)", async () => {
    cacheOrganizations(5, [alpha], 1);
    list.mockRejectedValue(new Error("Network error"));

    await render("/organizations/1/channels/9");

    expect(page()).not.toBeNull();
    expect(path()).toBe("/organizations/1/channels/9");
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("opens the cached default organization from a URL without one", async () => {
    cacheOrganizations(5, [alpha, beta], 2);
    list.mockReturnValue(new Promise(() => {}));

    await render("/");

    expect(path()).toBe("/organizations/2");
    expect(page()).not.toBeNull();
  });

  it("leaves the open organization when a refetched list drops it", async () => {
    cacheOrganizations(5, [alpha, beta], 2);
    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 2 });

    await render("/organizations/2/channels/9");
    expect(page()).not.toBeNull();
    expect(list).toHaveBeenCalledTimes(1);

    // A list that still has it changes nothing
    mockOrganizationState.organizations = [alpha, beta];
    mockOrganizationState.fetchedAt = 1;
    await render("/organizations/2/channels/9");
    expect(list).toHaveBeenCalledTimes(1);

    // Removed on another device: OrganizationContext refetched (and cached)
    // the list without it
    list.mockResolvedValue({ organizations: [alpha], current_organization_id: 2 });
    cacheOrganizations(5, [alpha], 2);
    mockOrganizationState.organizations = [alpha];
    mockOrganizationState.fetchedAt = 2;
    await render("/organizations/2/channels/9");

    expect(toast.error).toHaveBeenCalledWith(
      "You're no longer a member of that organization.",
      { id: "organization-not-a-member" },
    );
    expect(path()).toBe("/organizations/1");
    expect(switchTo).toHaveBeenCalledWith(1);
  });
});
