/**
 * "Notify me on this device when the app is in the background" in Settings →
 * Notifications inside the iOS or Android app. The shell's Capacitor bridge
 * is faked: the push plugin answers register() with a registration event, as
 * APNs and FCM do through @capacitor/push-notifications.
 *
 * It is offered only when the server has keys for the platform and the build
 * can register; turning it on asks for permission, registers the token with
 * the server and remembers it for this user, turning it off removes it, and
 * "Send a test notification" sends one to the token. On the next start of the
 * app the token is registered again without asking, a tapped notification
 * opens its channel or thread, and the badge follows the unread total.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { NativePushSection } from "../../../app/javascript/react/components/forms/NativePushSection";
import { nativePushDevicesService } from "../../../app/javascript/react/lib/services/nativePushDevices";
import { useNativePush } from "../../../app/javascript/react/lib/hooks/useNativePush";
import { notificationPath } from "../../../app/javascript/react/lib/utils/nativePush";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/nativePushDevices", () => ({
  nativePushDevicesService: {
    platforms: jest.fn(),
    register: jest.fn(),
    unregister: jest.fn(),
    sendTest: jest.fn(),
  },
}));

jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 7 } }),
}));

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const LABEL = "Notify me on this device when the app is in the background";
const APP_USER_AGENT = "Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 Mobile/15E148 ParlettoApp/0.1";
const TOKEN = "a1b2c3d4";
const STORAGE_KEY = "parletto.nativePush.7";

const service = nativePushDevicesService as unknown as Record<string, jest.Mock>;

type Callback = (data: unknown) => void;
let listeners: { plugin: string; event: string; callback: Callback }[];
let calls: { plugin: string; method: string; options?: object }[];
let permission: string;
let buildAvailable: boolean;
let registerAnswer: { event: string; data: unknown };

const emit = (event: string, data: unknown) =>
  listeners.filter((l) => l.event === event).forEach((l) => l.callback(data));

const installBridge = (
  platform = "ios",
  plugins = ["PushNotifications", "ParlettoServer"],
  shellMethods: string[] = []
) => {
  (window as unknown as { Capacitor: unknown }).Capacitor = {
    getPlatform: () => platform,
    PluginHeaders: plugins.map((name) => ({
      name,
      methods: name === "ParlettoServer" ? shellMethods.map((method) => ({ name: method })) : [],
    })),
    addListener: (plugin: string, event: string, callback: Callback) => {
      const entry = { plugin, event, callback };
      listeners.push(entry);
      return { remove: () => { listeners = listeners.filter((l) => l !== entry); } };
    },
    nativePromise: (plugin: string, method: string, options?: object) => {
      calls.push({ plugin, method, options });
      switch (`${plugin}.${method}`) {
        case "ParlettoServer.pushAvailable":
          return Promise.resolve({ available: buildAvailable });
        case "PushNotifications.checkPermissions":
          return Promise.resolve({ receive: permission });
        case "PushNotifications.requestPermissions":
          return Promise.resolve({ receive: permission === "prompt" ? "granted" : permission });
        case "PushNotifications.register":
          setTimeout(() => emit(registerAnswer.event, registerAnswer.data), 0);
          return Promise.resolve();
        default:
          return Promise.resolve();
      }
    },
  };
};

let container: HTMLDivElement;
let root: Root;

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

const render = async (element: React.ReactElement = <NativePushSection />) => {
  await act(async () => {
    root.render(<MemoryRouter initialEntries={["/user/settings/notifications"]}>{element}</MemoryRouter>);
  });
  await settle();
};

const checkbox = () => container.querySelector<HTMLInputElement>("#native_push_enabled");

const click = async (element: HTMLElement | null) => {
  await act(async () => { element!.click(); });
  await settle();
  await settle();
};

beforeEach(() => {
  jest.spyOn(navigator, "userAgent", "get").mockReturnValue(APP_USER_AGENT);
  listeners = [];
  calls = [];
  permission = "prompt";
  buildAvailable = true;
  registerAnswer = { event: "registration", data: { value: TOKEN } };
  localStorage.clear();
  service.platforms.mockResolvedValue({ platforms: ["ios", "android"] });
  service.register.mockResolvedValue({ native_push_device: { id: 1, platform: "ios" } });
  service.unregister.mockResolvedValue({ success: true });
  service.sendTest.mockResolvedValue({});
  installBridge();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete (window as unknown as { Capacitor?: unknown }).Capacitor;
  jest.clearAllMocks();
  jest.restoreAllMocks();
});

it("turning it on asks for permission, registers the token and remembers it", async () => {
  await render();
  expect(container.textContent).toContain(LABEL);
  expect(checkbox()!.checked).toBe(false);

  await click(checkbox());

  expect(calls.map((c) => c.method)).toEqual(
    expect.arrayContaining(["requestPermissions", "register"])
  );
  expect(service.register).toHaveBeenCalledWith("ios", TOKEN, false);
  expect(localStorage.getItem(STORAGE_KEY)).toBe(TOKEN);
  expect(checkbox()!.checked).toBe(true);
  expect(listeners.filter((l) => l.event.startsWith("registration"))).toHaveLength(0);
});

it("on Android it creates the messages channel before registering", async () => {
  installBridge("android");
  await render();

  await click(checkbox());

  const methods = calls.filter((c) => c.plugin === "PushNotifications").map((c) => c.method);
  expect(methods.indexOf("createChannel")).toBeLessThan(methods.indexOf("register"));
  expect(calls.find((c) => c.method === "createChannel")!.options).toMatchObject({ id: "messages", importance: 4 });
  expect(service.register).toHaveBeenCalledWith("android", TOKEN, false);
});

it("an Android build with notification actions registers saying so", async () => {
  installBridge("android", ["PushNotifications", "ParlettoServer"], ["get", "notificationActions"]);
  await render();

  await click(checkbox());

  expect(service.register).toHaveBeenCalledWith("android", TOKEN, true);
});

it("a registration error leaves it off and says so", async () => {
  registerAnswer = { event: "registrationError", data: { error: "no valid aps-environment entitlement" } };
  const { toast } = jest.requireMock("sonner");
  jest.spyOn(console, "error").mockImplementation(() => {});
  await render();

  await click(checkbox());

  expect(service.register).not.toHaveBeenCalled();
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  expect(checkbox()!.checked).toBe(false);
  expect(toast.error).toHaveBeenCalled();
});

it("is on when this user opted in here, and turning it off unregisters", async () => {
  permission = "granted";
  localStorage.setItem(STORAGE_KEY, TOKEN);
  await render();
  expect(checkbox()!.checked).toBe(true);

  await click(checkbox());

  expect(service.unregister).toHaveBeenCalledWith(TOKEN);
  expect(localStorage.getItem(STORAGE_KEY)).toBeNull();
  expect(checkbox()!.checked).toBe(false);
  // Permission is still granted: the pop-up mustn't offer it again
  expect(localStorage.getItem("parletto.notificationsPrompt.dismissed")).toBe("1");
});

it("denied permission can't be turned on and says where to allow it", async () => {
  permission = "denied";
  await render();

  expect(checkbox()!.disabled).toBe(true);
  expect(container.textContent).toContain("Allow them in this device's Settings");
});

it("says why when the server has no keys for this platform, the build can't, or the app is too old", async () => {
  service.platforms.mockResolvedValue({ platforms: ["android"] });
  await render();
  expect(checkbox()).toBeNull();
  expect(container.textContent).toContain("isn't set up to send notifications to the app");

  service.platforms.mockResolvedValue({ platforms: ["ios", "android"] });
  buildAvailable = false;
  await render(<NativePushSection key="build" />);
  expect(container.textContent).toContain("This build of the app can't receive notifications.");

  installBridge("ios", ["ParlettoServer"]);
  await render(<NativePushSection key="old" />);
  expect(container.textContent).toContain("Update the Parletto app");
});

it("asks the app again when it doesn't answer while the page loads", async () => {
  jest.useFakeTimers();
  const cap = (window as unknown as { Capacitor: { nativePromise: (...args: unknown[]) => Promise<unknown> } }).Capacitor;
  const answer = cap.nativePromise;
  let first = true;
  cap.nativePromise = (plugin, method, ...rest) => {
    if (method === "pushAvailable" && first) {
      first = false;
      return new Promise(() => {});
    }
    return answer(plugin, method, ...rest);
  };
  try {
    await act(async () => {
      root.render(<MemoryRouter><NativePushSection /></MemoryRouter>);
    });
    expect(container.textContent).toContain("Checking...");

    await act(async () => { await jest.advanceTimersByTimeAsync(5000); });

    expect(checkbox()).not.toBeNull();
  } finally {
    jest.useRealTimers();
  }
});

it("sends a test notification to this device and shows a failure", async () => {
  permission = "granted";
  localStorage.setItem(STORAGE_KEY, TOKEN);
  await render();

  const button = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Send a test notification")!;
  await click(button());
  expect(service.sendTest).toHaveBeenCalledWith(TOKEN);
  expect(container.querySelector('[role="status"]')!.textContent).toBe("Sent. It should appear in a moment.");

  service.sendTest.mockRejectedValue(new ApiError("This device is no longer registered. Turn the switch off and on again.", 410));
  await click(button());
  expect(container.querySelector('[role="status"]')!.textContent).toContain("no longer registered");
});

const Probe: React.FC<{ unread: number }> = ({ unread }) => {
  useNativePush(7, unread);
  return <span data-testid="path">{useLocation().pathname + useLocation().search}</span>;
};

it("at the start of the app, re-registers an opted-in user's token without asking", async () => {
  permission = "granted";
  localStorage.setItem(STORAGE_KEY, "old-token");
  registerAnswer = { event: "registration", data: { value: "new-token" } };

  await render(<Probe unread={0} />);
  await settle();

  expect(calls.map((c) => c.method)).not.toContain("requestPermissions");
  expect(service.register).toHaveBeenCalledWith("ios", "new-token", false);
  expect(localStorage.getItem(STORAGE_KEY)).toBe("new-token");
});

it("doesn't register a user who didn't opt in here, or whose permission was revoked", async () => {
  await render(<Probe unread={0} />);
  permission = "denied";
  localStorage.setItem("parletto.nativePush.8", TOKEN);
  await render(<Probe key="again" unread={0} />);

  expect(calls.map((c) => c.method)).not.toContain("register");
  expect(service.register).not.toHaveBeenCalled();
});

it("a tapped notification opens its channel or thread; the badge follows the unread total", async () => {
  await act(async () => {
    root.render(
      <MemoryRouter initialEntries={["/organizations/1/home"]}>
        <Routes>
          <Route path="*" element={<Probe unread={3} />} />
        </Routes>
      </MemoryRouter>
    );
  });

  await act(async () => {
    emit("pushNotificationActionPerformed", {
      actionId: "tap",
      notification: { data: { url: "/organizations/1/channels/7/threads/3?message=9", tag: "thread-3" } },
    });
  });

  expect(container.textContent).toBe("/organizations/1/channels/7/threads/3?message=9");
  expect(calls).toContainEqual({ plugin: "ParlettoServer", method: "setBadge", options: { count: 3 } });
});

it("only follows paths on this server", () => {
  expect(notificationPath({ notification: { data: { url: "/organizations/1/channels/2" } } })).toBe("/organizations/1/channels/2");
  expect(notificationPath({ notification: { data: { url: "https://evil.example/x" } } })).toBeNull();
  expect(notificationPath({ notification: { data: { url: "//evil.example/x" } } })).toBeNull();
  expect(notificationPath({ notification: {} })).toBeNull();
  expect(notificationPath({})).toBeNull();
});

it("does nothing in a browser", async () => {
  jest.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 Firefox/140.0");
  await render(<Probe unread={2} />);

  expect(calls).toHaveLength(0);
  expect(listeners).toHaveLength(0);
});
