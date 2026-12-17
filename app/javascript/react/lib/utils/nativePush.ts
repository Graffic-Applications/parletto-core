/**
 * Native push in the iOS and Android apps (mobile/, docs/mobile.md). The
 * shell injects Capacitor's bridge into the server's pages, but not
 * @capacitor/core, so the push plugin (@capacitor/push-notifications) and the
 * shell's own ParlettoServer plugin are called through the bridge directly.
 *
 * Opting in is per device and per user: the token this device registered is
 * kept in localStorage under the user's id. On every start of the app that
 * user's token is registered again, so it follows a new token from the
 * operating system and a new session after signing in again (signing out
 * deletes it on the server).
 */
import {
  nativePushDevicesService,
  NativePlatform,
} from "../services/nativePushDevices";
import { inNativeShell } from "./nativeShell";

type PermissionState = "prompt" | "prompt-with-rationale" | "granted" | "denied";

interface ListenerHandle {
  remove: () => Promise<void> | void;
}

interface CapacitorBridge {
  getPlatform: () => string;
  PluginHeaders?: { name: string; methods?: { name: string }[] }[];
  nativePromise: <T>(plugin: string, method: string, options?: object) => Promise<T>;
  addListener: (
    plugin: string,
    event: string,
    callback: (data: unknown) => void
  ) => ListenerHandle;
}

export interface NativeNotificationAction {
  notification?: { data?: { url?: unknown } };
}

const PUSH = "PushNotifications";
const SHELL = "ParlettoServer";
const STORAGE_PREFIX = "parletto.nativePush.";
const REGISTER_TIMEOUT_MS = 15000;
// A call made while Android's web view is still loading the page was seen
// never to be answered, which left Settings on "Checking..."
const CHECK_TIMEOUT_MS = 5000;
// Android groups the app's notifications under this channel, the one the
// server's FCM messages name (NativePush::Fcm::CHANNEL_ID)
const ANDROID_CHANNEL = {
  id: "messages",
  name: "Messages",
  description: "New messages, mentions and thread replies",
  importance: 4,
  visibility: 0,
};

const bridge = (): CapacitorBridge | null => {
  const capacitor = (window as unknown as { Capacitor?: CapacitorBridge })
    .Capacitor;
  return capacitor && typeof capacitor.nativePromise === "function"
    ? capacitor
    : null;
};

// Rejects when the shell doesn't answer in time
const answered = <T,>(promise: Promise<T>): Promise<T> =>
  new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("The app did not answer")),
      CHECK_TIMEOUT_MS
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

const hasPlugin = (name: string) =>
  !!bridge()?.PluginHeaders?.some((header) => header.name === name);

/**
 * Whether the app shows Reply and Mark as read on its message notifications
 * (PCORE-693): an Android build whose shell plugin has notificationActions.
 * The device is registered saying so, and the server then sends it
 * data-only messages that the app shows itself.
 */
export function nativeNotificationActions(): boolean {
  return !!bridge()
    ?.PluginHeaders?.find((header) => header.name === SHELL)
    ?.methods?.some((method) => method.name === "notificationActions");
}

/** "ios" or "android" inside the app with the push plugin, else null */
export function nativePushPlatform(): NativePlatform | null {
  if (!inNativeShell() || !hasPlugin(PUSH)) return null;
  const platform = bridge()?.getPlatform();
  return platform === "ios" || platform === "android" ? platform : null;
}

/** Whether this build can register: an Android build without Firebase can't */
export async function nativePushBuildAvailable(): Promise<boolean> {
  try {
    const { available } = await answered(
      bridge()!.nativePromise<{ available: boolean }>(SHELL, "pushAvailable")
    );
    return available;
  } catch {
    // A shell from before PCORE-445 has the push plugin only if it was
    // built with it, and iOS registers either way
    return bridge()?.getPlatform() === "ios";
  }
}

export async function nativePushPermission(): Promise<PermissionState> {
  const { receive } = await answered(
    bridge()!.nativePromise<{ receive: PermissionState }>(PUSH, "checkPermissions")
  );
  return receive;
}

export async function requestNativePushPermission(): Promise<PermissionState> {
  const { receive } = await bridge()!.nativePromise<{ receive: PermissionState }>(
    PUSH,
    "requestPermissions"
  );
  return receive;
}

const storageKey = (userId: number) => `${STORAGE_PREFIX}${userId}`;

/** The token this device registered for the user, if they opted in here */
export function storedNativePushToken(userId: number): string | null {
  try {
    return localStorage.getItem(storageKey(userId));
  } catch {
    return null;
  }
}

const storeToken = (userId: number, token: string | null) => {
  try {
    if (token) localStorage.setItem(storageKey(userId), token);
    else localStorage.removeItem(storageKey(userId));
  } catch {
    // Private mode or full storage: the switch is just off next time
  }
};

// Asks the operating system for this device's token: the plugin answers
// with a registration (or registrationError) event, not the call itself
const deviceToken = (cap: CapacitorBridge, platform: NativePlatform) =>
  new Promise<string>((resolve, reject) => {
    const handles: ListenerHandle[] = [];
    const done = () => {
      clearTimeout(timer);
      handles.forEach((handle) => handle.remove());
    };
    const timer = setTimeout(() => {
      done();
      reject(new Error("No device token from the push service"));
    }, REGISTER_TIMEOUT_MS);
    handles.push(
      cap.addListener(PUSH, "registration", (data) => {
        done();
        resolve((data as { value: string }).value);
      }),
      cap.addListener(PUSH, "registrationError", (data) => {
        done();
        reject(new Error((data as { error?: string }).error || "Registration failed"));
      })
    );
    const ready =
      platform === "android"
        ? cap.nativePromise(PUSH, "createChannel", ANDROID_CHANNEL)
        : Promise.resolve();
    ready
      .then(() => cap.nativePromise(PUSH, "register"))
      .catch((error) => {
        done();
        reject(error);
      });
  });

/**
 * Registers this device for the user: gets its token and sends it to the
 * server. Permission must already be granted. Returns the token.
 */
export async function registerNativePush(userId: number): Promise<string> {
  const cap = bridge();
  const platform = nativePushPlatform();
  if (!cap || !platform) throw new Error("Native push is not available");

  const token = await deviceToken(cap, platform);
  await nativePushDevicesService.register(platform, token, nativeNotificationActions());
  storeToken(userId, token);
  return token;
}

/** Stops notifications to this device for the user */
export async function unregisterNativePush(userId: number): Promise<void> {
  const token = storedNativePushToken(userId);
  if (token) await nativePushDevicesService.unregister(token);
  storeToken(userId, null);
}

/**
 * At the start of the app: registers the user's token again if they opted
 * in on this device and permission still stands. Never asks for permission
 * and never throws.
 */
export async function refreshNativePush(userId: number): Promise<void> {
  if (!nativePushPlatform() || !storedNativePushToken(userId)) return;
  try {
    if ((await nativePushPermission()) !== "granted") return;
    await registerNativePush(userId);
  } catch (error) {
    console.error("Error refreshing native push:", error);
  }
}

/**
 * The path a tapped notification opens: the url the server sent, if it is
 * one of this server's paths
 */
export function notificationPath(action: NativeNotificationAction): string | null {
  const url = action.notification?.data?.url;
  return typeof url === "string" && url.startsWith("/") && !url.startsWith("//")
    ? url
    : null;
}

/** Calls back with the path of each notification tapped. Returns a remover. */
export function onNativeNotificationTap(callback: (path: string) => void): () => void {
  const cap = bridge();
  if (!cap || !nativePushPlatform()) return () => {};
  const handle = cap.addListener(PUSH, "pushNotificationActionPerformed", (data) => {
    const path = notificationPath(data as NativeNotificationAction);
    if (path) callback(path);
  });
  return () => {
    handle.remove();
  };
}

/**
 * A notification the app has in the notification centre or shade. iOS
 * gives the push's url and tag in data; Android at least the tag.
 */
export interface DeliveredNativeNotification {
  id?: string | number;
  tag?: string;
  data?: { url?: unknown; tag?: unknown; [key: string]: unknown };
  [key: string]: unknown;
}

/** The app's notifications still shown on this device; none in a browser */
export async function deliveredNativeNotifications(): Promise<DeliveredNativeNotification[]> {
  const cap = bridge();
  if (!cap || !nativePushPlatform()) return [];
  const { notifications } = await answered(
    cap.nativePromise<{ notifications?: DeliveredNativeNotification[] }>(
      PUSH,
      "getDeliveredNotifications"
    )
  );
  return notifications ?? [];
}

/** Takes these of deliveredNativeNotifications off the device */
export async function removeNativeNotifications(
  notifications: DeliveredNativeNotification[]
): Promise<void> {
  const cap = bridge();
  if (!cap || !nativePushPlatform()) return;
  await answered(
    cap.nativePromise(PUSH, "removeDeliveredNotifications", { notifications })
  );
}

/** The app icon's badge, where the shell can set it (iOS) */
export function setNativeBadge(count: number): void {
  const cap = bridge();
  if (!cap || !inNativeShell()) return;
  cap.nativePromise(SHELL, "setBadge", { count }).catch(() => {});
}
