/**
 * PCORE-651: an open tab or app picks up organizations created, joined,
 * left or renamed elsewhere: on the organizations_changed push, and when the
 * user comes back to it in case the push was missed. Each refetch rewrites
 * this device's cache (PCORE-650).
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import {
  OrganizationProvider,
  useOrganization,
} from "../../../app/javascript/react/contexts/OrganizationContext";
import type { NotificationData } from "../../../app/javascript/react/contexts/NotificationsContext";
import { organizationsService } from "../../../app/javascript/react/lib/services/organizations";
import { readCachedOrganizations } from "../../../app/javascript/react/lib/utils/organizationCache";
import { FOREGROUND_REFRESH_INTERVAL_MS } from "../../../app/javascript/react/lib/hooks/useRefreshOnForeground";
import type { Organization } from "../../../app/javascript/react/types";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockUser = { id: 5, name: "Ana" };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

jest.mock("../../../app/javascript/react/lib/services/organizations", () => ({
  organizationsService: { list: jest.fn(), switch: jest.fn() },
}));

const mockHandlers = new Set<(data: NotificationData) => void>();
jest.mock("../../../app/javascript/react/contexts/NotificationsContext", () => {
  const { useEffect, useRef } = jest.requireActual("react");
  return {
    useNotificationSubscription: (handler: (data: NotificationData) => void) => {
      const ref = useRef(handler);
      ref.current = handler;
      useEffect(() => {
        const stable = (data: NotificationData) => ref.current(data);
        mockHandlers.add(stable);
        return () => mockHandlers.delete(stable);
      }, []);
    },
  };
});

const org = (id: number, name: string) =>
  ({ id, name, created_at: "", updated_at: "" }) as Organization;
const alpha = org(1, "Alpha");
const beta = org(2, "Beta");

const list = organizationsService.list as jest.Mock;

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
};

const Switcher = () => {
  const { organizations } = useOrganization();
  return <div data-testid="names">{organizations.map((o) => o.name).join(",")}</div>;
};

describe("OrganizationProvider", () => {
  let container: HTMLDivElement;
  let root: Root;
  let now: number;

  const names = () => container.querySelector('[data-testid="names"]')!.textContent;
  const push = (data: NotificationData) =>
    act(async () => mockHandlers.forEach((handler) => handler(data)));
  const render = () =>
    act(async () => {
      root.render(
        <MemoryRouter initialEntries={["/organizations/1"]}>
          <OrganizationProvider>
            <Switcher />
          </OrganizationProvider>
        </MemoryRouter>
      );
    });

  beforeEach(() => {
    window.localStorage.clear();
    now = 1_000_000;
    jest.spyOn(Date, "now").mockImplementation(() => now);
    list.mockReset().mockResolvedValue({ organizations: [alpha], current_organization_id: 1 });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.restoreAllMocks();
  });

  it("refetches on organizations_changed and caches the new list", async () => {
    await render();
    expect(names()).toBe("Alpha");
    expect(list).toHaveBeenCalledTimes(1);

    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 1 });
    await push({ type: "organizations_changed", organization_id: 2 });

    expect(list).toHaveBeenCalledTimes(2);
    expect(names()).toBe("Alpha,Beta");
    expect(readCachedOrganizations(5)?.organizations).toEqual([alpha, beta]);
  });

  it("ignores other notifications", async () => {
    await render();
    await push({ type: "new_channel", channel_id: 3 });
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("refetches when the user comes back after a while, and drops an organization left elsewhere", async () => {
    list.mockResolvedValue({ organizations: [alpha, beta], current_organization_id: 1 });
    await render();
    expect(names()).toBe("Alpha,Beta");

    list.mockResolvedValue({ organizations: [alpha], current_organization_id: 1 });
    // Just loaded: no second fetch for a quick tab switch
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(list).toHaveBeenCalledTimes(1);

    now += FOREGROUND_REFRESH_INTERVAL_MS;
    await act(async () => window.dispatchEvent(new Event("focus")));
    expect(list).toHaveBeenCalledTimes(2);
    expect(names()).toBe("Alpha");
    expect(readCachedOrganizations(5)?.organizations).toEqual([alpha]);
  });

  it("refetches when the cable reconnects", async () => {
    await render();
    now += FOREGROUND_REFRESH_INTERVAL_MS;
    await push({ type: "reconnected" });
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("keeps the latest answer when an older one arrives last", async () => {
    await render();
    const older = deferred<unknown>();
    const newer = deferred<unknown>();
    list.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);

    await push({ type: "organizations_changed" });
    await push({ type: "organizations_changed" });

    await act(async () =>
      newer.resolve({ organizations: [alpha, beta], current_organization_id: 1 })
    );
    await act(async () =>
      older.resolve({ organizations: [alpha], current_organization_id: 1 })
    );

    expect(names()).toBe("Alpha,Beta");
    expect(readCachedOrganizations(5)?.organizations).toEqual([alpha, beta]);
  });
});
