/**
 * The sidebar's "Turn on notifications" card. It shows only where turning
 * it on can work (push supported, permission not asked yet, no subscription,
 * not the native apps, not iOS Safari outside the Home Screen app) and until
 * it is dismissed on this device. "Turn on" asks for the permission first in
 * the click, then registers the service worker and subscribes; "Not now" keeps
 * it away on this device.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import {
  NotificationsPrompt,
  NOTIFICATIONS_PROMPT_DISMISSED_KEY,
} from "../../../app/javascript/react/components/layout/NotificationsPrompt";
import { pushSubscriptionsService } from "../../../app/javascript/react/lib/services/pushSubscriptions";
import { toast } from "sonner";

jest.mock("../../../app/javascript/react/lib/services/pushSubscriptions", () => ({
  pushSubscriptionsService: {
    vapidPublicKey: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
    sendTest: jest.fn(),
  },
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
};

const button = (text: string) =>
  Array.from(container.querySelectorAll("button")).find(
    (element) => element.textContent === text
  ) ?? null;

const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
  });
  await settle();
};

beforeEach(() => {
  localStorage.clear();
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

test("shown when push is supported and the permission wasn't asked yet", async () => {
  await render();

  expect(container.textContent).toContain(HEADING);
  expect(button("Turn on")).not.toBeNull();
  expect(button("Not now")).not.toBeNull();
  const settings = container.querySelector("a");
  expect(settings!.textContent).toBe("Settings → Notifications");
  expect(settings!.getAttribute("href")).toBe("/user/settings/notifications");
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
  expect(container.textContent).not.toContain(HEADING);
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
  expect(container.textContent).not.toContain(HEADING);
});

test("Turn on fails to subscribe: says so and points to Settings", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  subscribe.mockRejectedValue(new Error("offline"));
  await render();
  await click(button("Turn on")!);

  expect(toast.error).toHaveBeenCalledWith(
    expect.stringContaining("Settings → Notifications")
  );
  expect(container.textContent).not.toContain(HEADING);
});

test("Not now hides it and keeps it away on this device", async () => {
  await render();
  await click(button("Not now")!);

  expect(container.textContent).not.toContain(HEADING);
  expect(requestPermission).not.toHaveBeenCalled();
  expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).not.toBeNull();

  act(() => root.unmount());
  root = createRoot(container);
  await render();
  expect(container.textContent).not.toContain(HEADING);
  expect(vapidPublicKey).toHaveBeenCalledTimes(1);
});

test("unsupported: not shown", async () => {
  removePush();
  await render();

  expect(container.textContent).toBe("");
});

test("not on HTTPS: not shown", async () => {
  setGlobal(window, "isSecureContext", false);
  await render();

  expect(container.textContent).toBe("");
});

test.each(["granted", "denied"] as NotificationPermission[])(
  "permission already %s: not shown",
  async (answered) => {
    permission = answered;
    await render();

    expect(container.textContent).toBe("");
    expect(vapidPublicKey).not.toHaveBeenCalled();
  }
);

test("already subscribed: not shown", async () => {
  existing = fakeSubscription();
  await render();

  expect(container.textContent).toBe("");
});

test("no VAPID key from the server: not shown", async () => {
  jest.spyOn(console, "error").mockImplementation(() => {});
  vapidPublicKey.mockRejectedValue(new Error("500"));
  await render();

  expect(container.textContent).toBe("");
});

test("iOS Safari outside the Home Screen app: says how to add it, no Turn on", async () => {
  setGlobal(navigator, "standalone", false);
  setGlobal(navigator, "maxTouchPoints", 5);
  await render();

  expect(container.textContent).toContain("Get notifications on this phone");
  expect(container.textContent).toContain("Add to Home Screen");
  expect(container.textContent).not.toContain("Turn on");
  expect(subscribe).not.toHaveBeenCalled();

  await click(button("Got it")!);
  expect(container.textContent).toBe("");
  expect(localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY)).toBe("1");
});

test("iOS Safari, dismissed before: not shown", async () => {
  setGlobal(navigator, "standalone", false);
  setGlobal(navigator, "maxTouchPoints", 5);
  localStorage.setItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY, "1");
  await render();

  expect(container.textContent).toBe("");
});

test("iOS Safari, no VAPID key from the server: no Home Screen hint", async () => {
  setGlobal(navigator, "standalone", false);
  setGlobal(navigator, "maxTouchPoints", 5);
  vapidPublicKey.mockResolvedValue({ vapid_public_key: null });
  await render();

  expect(container.textContent).toBe("");
});

test("Safari on a Mac (standalone false, no touch): the usual Turn on", async () => {
  setGlobal(navigator, "standalone", false);
  setGlobal(navigator, "maxTouchPoints", 0);
  await render();

  expect(container.textContent).toContain(HEADING);
});

test("the iOS Home Screen app: shown", async () => {
  setGlobal(navigator, "standalone", true);
  await render();

  expect(container.textContent).toContain(HEADING);
});

test("the native apps: not shown", async () => {
  jest
    .spyOn(navigator, "userAgent", "get")
    .mockReturnValue("Mozilla/5.0 ParlettoApp/1.0");
  await render();

  expect(container.textContent).toBe("");
});
