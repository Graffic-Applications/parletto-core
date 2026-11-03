/**
 * PCORE-285: "Notify me on this device when Parletto is closed" in Settings →
 * Notifications. Without HTTPS or push support it says so instead of a
 * toggle; with permission not asked yet, turning it on asks, registers the
 * service worker and subscribes; granted with a subscription it is on and
 * turning it off unsubscribes; denied it is off and can't be turned on.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { WebPushSection } from "../../../app/javascript/react/components/forms/WebPushSection";
import { pushSubscriptionsService } from "../../../app/javascript/react/lib/services/pushSubscriptions";

jest.mock("../../../app/javascript/react/lib/services/pushSubscriptions", () => ({
  pushSubscriptionsService: {
    vapidPublicKey: jest.fn(),
    subscribe: jest.fn(),
    unsubscribe: jest.fn(),
  },
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LABEL = "Notify me on this device when Parletto is closed";
const ENDPOINT = "https://push.example.com/device";
const VAPID = "BAEC"; // base64url of 0x04 0x01 0x02

const vapidPublicKey = pushSubscriptionsService.vapidPublicKey as jest.Mock;
const subscribe = pushSubscriptionsService.subscribe as jest.Mock;
const unsubscribe = pushSubscriptionsService.unsubscribe as jest.Mock;

let container: HTMLDivElement;
let root: Root;
let permission: NotificationPermission;
let requestPermission: jest.Mock;
let existing: ReturnType<typeof fakeSubscription> | null;
let pushManager: { getSubscription: jest.Mock; subscribe: jest.Mock };
let register: jest.Mock;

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
  delete (navigator as unknown as Record<string, unknown>).serviceWorker;
};

const render = async () => {
  await act(async () => {
    root.render(<WebPushSection />);
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const checkbox = () =>
  container.querySelector<HTMLInputElement>("#web_push_enabled");

const click = async (element: HTMLElement) => {
  await act(async () => {
    element.click();
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

beforeEach(() => {
  permission = "default";
  existing = null;
  requestPermission = jest.fn(async () => {
    permission = "granted";
    return permission;
  });
  pushManager = {
    getSubscription: jest.fn(async () => existing),
    subscribe: jest.fn(async () => {
      existing = fakeSubscription();
      return existing;
    }),
  };
  register = jest.fn().mockResolvedValue({});
  vapidPublicKey.mockReset().mockResolvedValue({ vapid_public_key: VAPID });
  subscribe.mockReset().mockResolvedValue({ push_subscription: { id: 1, endpoint: ENDPOINT } });
  unsubscribe.mockReset().mockResolvedValue({ success: true });
  installPush();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  removePush();
});

test("unsupported: says it needs HTTPS and push support, no toggle", async () => {
  removePush();
  await render();

  expect(container.textContent).toContain(LABEL);
  expect(container.textContent).toContain("Needs HTTPS and a browser that supports push");
  expect(checkbox()).toBeNull();
});

test("not on HTTPS counts as unsupported", async () => {
  setGlobal(window, "isSecureContext", false);
  await render();

  expect(container.textContent).toContain("Needs HTTPS and a browser that supports push");
  expect(checkbox()).toBeNull();
});

test("default: off; turning it on asks, registers the worker and subscribes", async () => {
  await render();

  expect(container.textContent).toContain(LABEL);
  expect(checkbox()!.checked).toBe(false);
  expect(checkbox()!.disabled).toBe(false);
  expect(subscribe).not.toHaveBeenCalled();

  await click(checkbox()!);

  expect(requestPermission).toHaveBeenCalled();
  expect(register).toHaveBeenCalledWith("/service-worker.js");
  expect(pushManager.subscribe).toHaveBeenCalledWith({
    userVisibleOnly: true,
    applicationServerKey: Uint8Array.from([4, 1, 2]),
  });
  expect(subscribe).toHaveBeenCalledWith({
    endpoint: ENDPOINT,
    keys: { p256dh: "p256dh", auth: "auth" },
  });
  expect(checkbox()!.checked).toBe(true);
});

test("default: refusing the prompt leaves it off and blocked", async () => {
  requestPermission.mockImplementation(async () => {
    permission = "denied";
    return permission;
  });
  await render();
  await click(checkbox()!);

  expect(register).not.toHaveBeenCalled();
  expect(subscribe).not.toHaveBeenCalled();
  expect(checkbox()!.checked).toBe(false);
  expect(checkbox()!.disabled).toBe(true);
});

test("granted with a subscription: on, sent again, and turning it off unsubscribes", async () => {
  permission = "granted";
  existing = fakeSubscription();
  const held = existing;
  await render();

  expect(checkbox()!.checked).toBe(true);
  expect(subscribe).toHaveBeenCalledWith({
    endpoint: ENDPOINT,
    keys: { p256dh: "p256dh", auth: "auth" },
  });

  await click(checkbox()!);

  expect(unsubscribe).toHaveBeenCalledWith(ENDPOINT);
  expect(held.unsubscribe).toHaveBeenCalled();
  expect(checkbox()!.checked).toBe(false);
});

test("granted without a subscription: off, and turning it on doesn't ask again", async () => {
  permission = "granted";
  await render();

  expect(checkbox()!.checked).toBe(false);
  expect(subscribe).not.toHaveBeenCalled();

  await click(checkbox()!);

  expect(requestPermission).not.toHaveBeenCalled();
  expect(subscribe).toHaveBeenCalled();
  expect(checkbox()!.checked).toBe(true);
});

test("denied: off and disabled, with how to allow it", async () => {
  permission = "denied";
  existing = fakeSubscription();
  await render();

  expect(checkbox()!.checked).toBe(false);
  expect(checkbox()!.disabled).toBe(true);
  expect(container.textContent).toContain("Notifications are blocked for Parletto in this browser");
  expect(subscribe).not.toHaveBeenCalled();
});
