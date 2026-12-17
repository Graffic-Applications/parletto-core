/**
 * The "Turn on notifications" pop-up after signing in. In a browser it shows
 * only where turning it on can work (push supported, permission not asked
 * yet, no subscription, not iOS Safari outside the Home Screen app). In the
 * iOS and Android apps it shows where the server and the build can register,
 * the user has no token on this device and the permission wasn't refused.
 * Either way only until it is answered on this device. "Turn on" asks for the
 * permission first in the click, then subscribes or registers; "Not now"
 * keeps it away. The dialog renders into document.body.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import {
  NotificationsPrompt,
  NOTIFICATIONS_PROMPT_DISMISSED_KEY,
} from "../../../app/javascript/react/components/layout/NotificationsPrompt";
import { pushSubscriptionsService } from "../../../app/javascript/react/lib/services/pushSubscriptions";
import { nativePushDevicesService } from "../../../app/javascript/react/lib/services/nativePushDevices";
import { toast } from "sonner";

jest.mock("../../../app/javascript/react/lib/services/pushSubscriptions", () => ({
  pushSubscriptionsService: {
    vapidPublicKey: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
    sendTest: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/lib/services/nativePushDevices", () => ({
  nativePushDevicesService: {
    platforms: jest.fn(),
    register: jest.fn(),
    unregister: jest.fn(),
    sendTest: jest.fn(),
  },
}));

let mockUser: { id: number } | null = { id: 7 };
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: mockUser }),
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HEADING = "Turn on notifications";
const ENDPOINT = "https://push.example.com/device";
const VAPID = "BAEC"; // base64url of 0x04 0x01 0x02

const vapidPublicKey = pushSubscriptionsService.vapidPublicKey as jest.Mock;
const subscribe = pushSubscriptionsService.subscribe as jest.Mock;
const nativeService = nativePushDevicesService as unknown as Record<string, jest.Mock>;

let container: HTMLDivElement;
let root: Root;
let permission: NotificationPermission;
let requestPermission: jest.Mock;
let existing: ReturnType<typeof fakeSubscription> | null;
let pushManager: { getSubscription: jest.Mock; subscribe: jest.Mock };
let register: jest.Mock;
let calls: string[];

function fakeSubscription(endpoint = ENDPOINT) {
  return {
    endpoint,
    unsubscribe: jest.fn().mockResolvedValue(true),
    toJSON: () => ({ endpoint, keys: { p256dh: "p256dh", auth: "auth" } }),
  };
}

const setGlobal = (target: object, key: string, value: unknown) =>
  Object.defineProperty(target, key, { value, configurable: true, writable: true });

const installPush = () => {
  setGlobal(window, "isSecureContext", true);
  setGlobal(window, "PushManager", function PushManager() {});
  setGlobal(window, "Notification", {
    get permission() {
      return permission;
    },
    requestPermission,
  });
  const registration = { scope: "http://localhost/", pushManager };
  setGlobal(navigator, "serviceWorker", {
    register,
    ready: Promise.resolve(registration),
    getRegistration: jest.fn().mockResolvedValue(registration),
  });
};

const removePush = () => {
  for (const key of ["isSecureContext", "PushManager", "Notification"]) {
    delete (window as unknown as Record<string, unknown>)[key];
  }
  for (const key of ["serviceWorker", "standalone", "maxTouchPoints"]) {
    delete (navigator as unknown as Record<string, unknown>)[key];
  }
};

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

const render = async () => {
  await act(async () => {
    root.render(
      <MemoryRouter>
        <NotificationsPrompt />
      </MemoryRouter>
    );
  });
  await settle();
  await settle();
};

const text = () => document.body.textContent ?? "";

const prompt = () => document.querySelector("[data-notifications-prompt]");

const button = (label: string) =>
  Array.from(document.body.querySelectorAll("button")).find(
    (element) => element.textContent === label
  ) ?? null;

const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
  });
  await settle();
  await settle();
};

beforeEach(() => {
  localStorage.clear();
  mockUser = { id: 7 };
  permission = "default";
  existing = null;
  calls = [];
  requestPermission = jest.fn(async () => {
    calls.push("requestPermission");
    permission = "granted";
    return permission;
  });
  pushManager = {
    getSubscription: jest.fn(async () => existing),
    subscribe: jest.fn(async () => {
      calls.push("subscribe");
      existing = fakeSubscription();
      return existing;
    }),
  };
  register = jest.fn(async () => {
    calls.push("register");
    return {};
  });
  vapidPublicKey.mockReset().mockResolvedValue({ vapid_public_key: VAPID });
  subscribe.mockReset().mockResolvedValue({ push_subscription: { id: 1, endpoint: ENDPOINT } });
  (toast.success as jest.Mock).mockReset();
  (toast.error as jest.Mock).mockReset();
  installPush();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  removePush();
  jest.restoreAllMocks();
});

describe("in a browser", () => {
  test("shown as a dialog when push is supported and the permission wasn't asked yet", async () => {
    await render();

    expect(prompt()!.getAttribute("role")).toBe("dialog");
    expect(text()).toContain(HEADING);
    expect(button("Turn on")).not.toBeNull();
    expect(button("Not now")).not.toBeNull();
    const settings = document.querySelector("[data-notifications-prompt] a");
    expect(settings!.textContent).toBe("Settings → Notifications");
    expect(settings!.getAttribute("href")).toBe("/user/settings/notifications");
    // Never asks the browser before a tap
    expect(requestPermission).not.toHaveBeenCalled();
  });

  test("Turn on asks first, then subscribes this device in the same click", async () => {
    await render();
    await click(button("Turn on")!);

    expect(calls).toEqual(["requestPermission", "register", "subscribe"]);
    expect(register).toHaveBeenCalledWith("/service-worker.js");
    expect(pushManager.subscribe).toHaveBeenCalledWith({
      userVisibleOnly: true,
      applicationServerKey: Uint8Array.from([4, 1, 2]),
    });
    // The key fetched before the click is used, not fetched again
    expect(vapidPublicKey).toHaveBeenCalledTimes(1);
    expect(subscribe).toHaveBeenCalledWith({
      endpoint: ENDPOINT,
      keys: { p256dh: "p256dh", auth: "auth" },
    });
    expect(toast.success).toHaveBeenCalled();
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).toBe("1");
  });

  test("Turn on and blocked: hides, nothing subscribed", async () => {
    requestPermission.mockImplementation(async () => {
      permission = "denied";
      return permission;
    });
    await render();
    await click(button("Turn on")!);

    expect(pushManager.subscribe).not.toHaveBeenCalled();
    expect(subscribe).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  test("Turn on fails to subscribe: says so and points to Settings", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    subscribe.mockRejectedValue(new Error("offline"));
    await render();
    await click(button("Turn on")!);

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("Settings → Notifications")
    );
    expect(prompt()).toBeNull();
  });

  test("Not now hides it and keeps it away on this device", async () => {
    await render();
    await click(button("Not now")!);

    expect(prompt()).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).not.toBeNull();

    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(prompt()).toBeNull();
    expect(vapidPublicKey).toHaveBeenCalledTimes(1);
  });

  test("Escape counts as Not now", async () => {
    await render();
    await act(async () => {
      prompt()!.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
      );
    });
    await settle();

    expect(prompt()).toBeNull();
    expect(requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).toBe("1");
  });

  test("not signed in: not shown", async () => {
    mockUser = null;
    await render();

    expect(prompt()).toBeNull();
    expect(vapidPublicKey).not.toHaveBeenCalled();
  });

  test("unsupported: not shown", async () => {
    removePush();
    await render();

    expect(prompt()).toBeNull();
  });

  test("not on HTTPS: not shown", async () => {
    setGlobal(window, "isSecureContext", false);
    await render();

    expect(prompt()).toBeNull();
  });

  test.each(["granted", "denied"] as NotificationPermission[])(
    "permission already %s: not shown",
    async (answered) => {
      permission = answered;
      await render();

      expect(prompt()).toBeNull();
      expect(vapidPublicKey).not.toHaveBeenCalled();
    }
  );

  test("already subscribed: not shown", async () => {
    existing = fakeSubscription();
    await render();

    expect(prompt()).toBeNull();
  });

  test("no VAPID key from the server: not shown", async () => {
    jest.spyOn(console, "error").mockImplementation(() => {});
    vapidPublicKey.mockRejectedValue(new Error("500"));
    await render();

    expect(prompt()).toBeNull();
  });

  test("iOS Safari outside the Home Screen app: says how to add it, no Turn on", async () => {
    setGlobal(navigator, "standalone", false);
    setGlobal(navigator, "maxTouchPoints", 5);
    await render();

    expect(text()).toContain("Get notifications on this phone");
    expect(text()).toContain("Add to Home Screen");
    expect(button("Turn on")).toBeNull();
    expect(subscribe).not.toHaveBeenCalled();

    await click(button("Got it")!);
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).toBe("1");
  });

  test("iOS Safari, dismissed before: not shown", async () => {
    setGlobal(navigator, "standalone", false);
    setGlobal(navigator, "maxTouchPoints", 5);
    localStorage.setItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY, "1");
    await render();

    expect(prompt()).toBeNull();
  });

  test("iOS Safari, no VAPID key from the server: no Home Screen hint", async () => {
    setGlobal(navigator, "standalone", false);
    setGlobal(navigator, "maxTouchPoints", 5);
    vapidPublicKey.mockResolvedValue({ vapid_public_key: null });
    await render();

    expect(prompt()).toBeNull();
  });

  test("Safari on a Mac (standalone false, no touch): the usual Turn on", async () => {
    setGlobal(navigator, "standalone", false);
    setGlobal(navigator, "maxTouchPoints", 0);
    await render();

    expect(text()).toContain(HEADING);
  });

  test("the iOS Home Screen app: shown", async () => {
    setGlobal(navigator, "standalone", true);
    await render();

    expect(text()).toContain(HEADING);
  });
});

describe("in the iOS and Android apps", () => {
  const APP_USER_AGENT = "Mozilla/5.0 (Linux; Android 14) ParlettoApp/0.1";
  const TOKEN = "fcm-token";
  let nativePermission: string;
  let buildAvailable: boolean;
  let nativeCalls: string[];

  const installBridge = (platform = "android") => {
    const listeners: { event: string; callback: (data: unknown) => void }[] = [];
    (window as unknown as { Capacitor: unknown }).Capacitor = {
      getPlatform: () => platform,
      PluginHeaders: [{ name: "PushNotifications" }, { name: "ParlettoServer" }],
      addListener: (_plugin: string, event: string, callback: (data: unknown) => void) => {
        const entry = { event, callback };
        listeners.push(entry);
        return { remove: () => listeners.splice(listeners.indexOf(entry), 1) };
      },
      nativePromise: (plugin: string, method: string) => {
        nativeCalls.push(method);
        switch (`${plugin}.${method}`) {
          case "ParlettoServer.pushAvailable":
            return Promise.resolve({ available: buildAvailable });
          case "PushNotifications.checkPermissions":
            return Promise.resolve({ receive: nativePermission });
          case "PushNotifications.requestPermissions":
            nativePermission = nativePermission === "prompt" ? "granted" : nativePermission;
            return Promise.resolve({ receive: nativePermission });
          case "PushNotifications.register":
            setTimeout(() =>
              listeners
                .filter((l) => l.event === "registration")
                .forEach((l) => l.callback({ value: TOKEN }))
            );
            return Promise.resolve();
          default:
            return Promise.resolve();
        }
      },
    };
  };

  beforeEach(() => {
    jest.spyOn(navigator, "userAgent", "get").mockReturnValue(APP_USER_AGENT);
    nativePermission = "prompt";
    buildAvailable = true;
    nativeCalls = [];
    nativeService.platforms.mockReset().mockResolvedValue({ platforms: ["ios", "android"] });
    nativeService.register
      .mockReset()
      .mockResolvedValue({ native_push_device: { id: 1, platform: "android" } });
    installBridge();
  });

  afterEach(() => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  });

  test("shown without asking the operating system", async () => {
    await render();

    expect(text()).toContain(HEADING);
    expect(nativeCalls).not.toContain("requestPermissions");
    // Web Push isn't offered in the app
    expect(vapidPublicKey).not.toHaveBeenCalled();
  });

  test("Turn on asks for POST_NOTIFICATIONS, then registers the token", async () => {
    await render();
    await click(button("Turn on")!);
    await settle();

    expect(nativeCalls).toEqual(
      expect.arrayContaining(["requestPermissions", "createChannel", "register"])
    );
    expect(nativeCalls.indexOf("requestPermissions")).toBeLessThan(
      nativeCalls.indexOf("register")
    );
    expect(nativeService.register).toHaveBeenCalledWith("android", TOKEN, false);
    expect(localStorage.getItem("parletto.nativePush.7")).toBe(TOKEN);
    expect(toast.success).toHaveBeenCalled();
    expect(prompt()).toBeNull();
    expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).toBe("1");
  });

  test("Turn on and refused: nothing registered", async () => {
    await render();
    nativePermission = "denied";
    await click(button("Turn on")!);

    expect(nativeService.register).not.toHaveBeenCalled();
    expect(prompt()).toBeNull();
  });

  test("Android before 13 (granted without asking): registers without a question", async () => {
    nativePermission = "granted";
    await render();
    await click(button("Turn on")!);
    await settle();

    expect(nativeCalls).not.toContain("requestPermissions");
    expect(nativeService.register).toHaveBeenCalledWith("android", TOKEN, false);
  });

  test("Not now: nothing asked, not shown again", async () => {
    await render();
    await click(button("Not now")!);

    expect(nativeCalls).not.toContain("requestPermissions");
    act(() => root.unmount());
    root = createRoot(container);
    await render();
    expect(prompt()).toBeNull();
  });

  test("permission denied: not shown (Settings explains it)", async () => {
    nativePermission = "denied";
    await render();

    expect(prompt()).toBeNull();
  });

  test("already turned on here: not shown", async () => {
    localStorage.setItem("parletto.nativePush.7", TOKEN);
    await render();

    expect(prompt()).toBeNull();
    expect(nativeService.platforms).not.toHaveBeenCalled();
  });

  test("server without keys for this platform: not shown", async () => {
    nativeService.platforms.mockResolvedValue({ platforms: ["ios"] });
    await render();

    expect(prompt()).toBeNull();
  });

  test("build without Firebase: not shown", async () => {
    buildAvailable = false;
    await render();

    expect(prompt()).toBeNull();
  });

  test("an app without the push plugin: not shown", async () => {
    delete (window as unknown as { Capacitor?: unknown }).Capacitor;
    await render();

    expect(prompt()).toBeNull();
    expect(vapidPublicKey).not.toHaveBeenCalled();
  });
});
