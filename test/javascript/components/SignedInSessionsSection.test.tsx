/**
 * PCORE-273: "Where you're signed in" in Settings → About Me lists the
 * member's sessions and signs out one or all of the others.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { SignedInSessionsSection } from "../../../app/javascript/react/components/forms/SignedInSessionsSection";
import { sessionsService } from "../../../app/javascript/react/lib/services/sessions";
import { deviceLabel } from "../../../app/javascript/react/lib/utils/deviceLabel";
import { toast } from "sonner";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/lib/services/sessions", () => ({
  sessionsService: { list: jest.fn(), destroy: jest.fn(), destroyOthers: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const CHROME_MAC =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const SAFARI_IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const FIREFOX_LINUX = "Mozilla/5.0 (X11; Linux x86_64; rv:131.0) Gecko/20100101 Firefox/131.0";

const minutesAgo = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString();

const sessions = () => [
  { id: 1, user_agent: CHROME_MAC, ip_address: "203.0.113.4", created_at: minutesAgo(600), last_seen_at: minutesAgo(5), current: true },
  { id: 2, user_agent: SAFARI_IPHONE, ip_address: "198.51.100.7", created_at: minutesAgo(9000), last_seen_at: minutesAgo(3 * 24 * 60), current: false },
  { id: 3, user_agent: null, ip_address: null, created_at: minutesAgo(20000), last_seen_at: minutesAgo(10 * 24 * 60), current: false },
];

describe("deviceLabel", () => {
  it("names the browser and the system", () => {
    expect(deviceLabel(CHROME_MAC)).toBe("Chrome on macOS");
    expect(deviceLabel(SAFARI_IPHONE)).toBe("Safari on iPhone");
    expect(deviceLabel(FIREFOX_LINUX)).toBe("Firefox on Linux");
    expect(
      deviceLabel("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 Edg/130.0.0.0"),
    ).toBe("Edge on Windows");
    expect(
      deviceLabel("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36"),
    ).toBe("Chrome on Android");
  });

  it("falls back to Unknown device", () => {
    expect(deviceLabel(null)).toBe("Unknown device");
    expect(deviceLabel("")).toBe("Unknown device");
    expect(deviceLabel("curl/8.4.0")).toBe("Unknown device");
  });
});

describe("SignedInSessionsSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    (sessionsService.list as jest.Mock).mockReset().mockResolvedValue({ sessions: sessions() });
    (sessionsService.destroy as jest.Mock).mockReset().mockResolvedValue({ success: true });
    (sessionsService.destroyOthers as jest.Mock).mockReset().mockResolvedValue({ success: true, signed_out: 2 });
    (toast.success as jest.Mock).mockReset();
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const render = async () => {
    await act(async () => {
      root.render(<SignedInSessionsSection />);
    });
  };

  const rows = () => Array.from(container.querySelectorAll("[data-testid='signed-in-session']"));
  const button = (text: string) =>
    Array.from(container.querySelectorAll("button")).find((b) => b.textContent === text);

  it("lists the sessions with this device marked and no Sign out on it", async () => {
    await render();

    expect(container.querySelector("h2")!.textContent).toBe("Where you're signed in");
    expect(container.textContent).toContain('"within the last hour"');
    const [current, phone, unknown] = rows();
    expect(current.textContent).toContain("Chrome on macOS");
    expect(current.textContent).toContain("This device");
    expect(current.textContent).toContain("203.0.113.4");
    expect(current.textContent).toContain("Last seen within the last hour");
    expect(current.querySelector("button")).toBeNull();

    expect(phone.textContent).toContain("Safari on iPhone");
    expect(phone.textContent).not.toContain("This device");
    expect(phone.textContent).toContain("Last seen 3 days ago");
    expect(phone.querySelector("button")!.getAttribute("aria-label")).toBe("Sign out Safari on iPhone");

    expect(unknown.textContent).toContain("Unknown device");
    expect(unknown.textContent).toContain("Unknown IP address");
    expect(button("Sign out all other sessions")).toBeDefined();
  });

  it("signs out one other session", async () => {
    await render();

    await act(async () => {
      rows()[1].querySelector("button")!.click();
    });

    expect(sessionsService.destroy).toHaveBeenCalledWith(2);
    expect(rows()).toHaveLength(2);
    expect(container.textContent).not.toContain("Safari on iPhone");
    expect(toast.success).toHaveBeenCalledWith("Signed out Safari on iPhone");
  });

  it("signs out all other sessions and keeps this one", async () => {
    await render();

    await act(async () => {
      button("Sign out all other sessions")!.click();
    });

    expect(sessionsService.destroyOthers).toHaveBeenCalled();
    expect(rows()).toHaveLength(1);
    expect(rows()[0].textContent).toContain("This device");
    expect(button("Sign out all other sessions")).toBeUndefined();
  });
});
