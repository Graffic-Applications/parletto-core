/**
 * PCORE-240: the user popover shows the person's local time, "3:42 PM local
 * time", and how far ahead or behind your own clock it is. The clock is fixed
 * and both zones are named, so the host's zone never matters.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { PresenceProvider } from "../../../app/javascript/react/contexts/PresenceContext";
import { UserPopover } from "../../../app/javascript/react/components/ui/UserPopover";
import {
  formatTimeIn,
  localTimeLine,
  zoneOffsetMinutes,
} from "../../../app/javascript/react/lib/utils/localTime";
import { User } from "../../../app/javascript/react/types";

jest.mock("../../../app/javascript/react/lib/hooks/useActionCable", () => ({
  useActionCable: () => null,
}));

jest.mock("../../../app/javascript/react/lib/services/channels", () => ({
  channelsService: { members: jest.fn(), checkExistingDM: jest.fn() },
}));

const mockViewer: { time_zone: string | null } = { time_zone: "Europe/Berlin" };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({
    user: { id: 1, name: "Me", email: "me@example.com", time_zone: mockViewer.time_zone },
  }),
}));

jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ currentOrganization: { id: 7, name: "Acme" } }),
}));

jest.mock("../../../app/javascript/react/lib/utils/localTime", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/utils/localTime"),
  browserTimeZone: () => "Asia/Tokyo",
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Thursday, between the end of EU summer time (Oct 25) and US DST (Nov 1):
// New York is UTC-4, Berlin UTC+1
const NOW = new Date("2026-10-29T18:42:00Z");

const ana = (time_zone: string | null): User => ({
  id: 2,
  name: "Ana",
  email: "ana@example.com",
  time_zone,
  created_at: "2026-10-28T10:00:00Z",
  updated_at: "2026-10-28T10:00:00Z",
});

describe("localTimeLine", () => {
  it("formats their time and the difference from yours", () => {
    expect(localTimeLine("America/New_York", "Europe/Berlin", NOW)).toBe(
      "2:42 PM local time (5 h behind)"
    );
    expect(localTimeLine("Europe/Berlin", "America/New_York", NOW)).toBe(
      "7:42 PM local time (5 h ahead)"
    );
    expect(localTimeLine("Asia/Kolkata", "Europe/Berlin", NOW)).toBe(
      "12:12 AM local time (4 h 30 min ahead)"
    );
    expect(localTimeLine("Asia/Kathmandu", "Asia/Kolkata", NOW)).toBe(
      "12:27 AM local time (15 min ahead)"
    );
  });

  it("leaves out the difference when the clocks agree, even across zone names", () => {
    expect(localTimeLine("Europe/Berlin", "Europe/Berlin", NOW)).toBe("7:42 PM local time");
    expect(localTimeLine("Europe/Paris", "Europe/Berlin", NOW)).toBe("7:42 PM local time");
    expect(localTimeLine("Europe/Berlin", null, NOW)).toBe("7:42 PM local time");
  });

  it("is null when their zone is unset or unknown", () => {
    expect(localTimeLine(null, "Europe/Berlin", NOW)).toBeNull();
    expect(localTimeLine(undefined, "Europe/Berlin", NOW)).toBeNull();
    expect(localTimeLine("Mars/Olympus_Mons", "Europe/Berlin", NOW)).toBeNull();
  });

  it("follows daylight saving time", () => {
    // A week earlier Berlin was still on summer time, UTC+2
    const summer = new Date("2026-10-22T18:42:00Z");
    expect(zoneOffsetMinutes("Europe/Berlin", summer)).toBe(120);
    expect(zoneOffsetMinutes("Europe/Berlin", NOW)).toBe(60);
    expect(formatTimeIn("UTC", new Date("2026-10-29T00:05:00Z"))).toBe("12:05 AM");
    expect(formatTimeIn("UTC", new Date("2026-10-29T12:05:00Z"))).toBe("12:05 PM");
  });
});

describe("local time in the user popover", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.useFakeTimers({ now: NOW });
    mockViewer.time_zone = "Europe/Berlin";
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.useRealTimers();
  });

  const openPopover = (user: User) => {
    act(() => {
      root.render(
        <MemoryRouter>
          <PresenceProvider organizationId={7}>
            <UserPopover user={user}>
              <span>Ana</span>
            </UserPopover>
          </PresenceProvider>
        </MemoryRouter>
      );
    });
    act(() => {
      container
        .querySelector("span")!
        .parentElement!.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
    });
  };

  const line = () =>
    container.querySelector("[data-testid='user-popover-local-time']")?.textContent;

  it("shows their local time and how far it is from yours, and keeps ticking", () => {
    openPopover(ana("America/New_York"));
    expect(line()).toBe("2:42 PM local time (5 h behind)");

    act(() => {
      jest.advanceTimersByTime(60_000);
    });
    expect(line()).toBe("2:43 PM local time (5 h behind)");
  });

  it("compares with the browser's zone when you haven't saved one", () => {
    mockViewer.time_zone = null;
    openPopover(ana("America/New_York"));
    // Tokyo is UTC+9
    expect(line()).toBe("2:42 PM local time (13 h behind)");
  });

  it("shows nothing when their zone is unset", () => {
    openPopover(ana(null));
    expect(container.textContent).toContain("Send direct message");
    expect(line()).toBeUndefined();
    expect(container.textContent).not.toContain("local time");
  });
});
