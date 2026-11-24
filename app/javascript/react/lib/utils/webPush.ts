import { pushSubscriptionsService } from "../services/pushSubscriptions";

const SERVICE_WORKER_URL = "/service-worker.js";

// Push needs a secure context (HTTPS, or localhost) and the three APIs
export const webPushSupported = () =>
  typeof window !== "undefined" &&
  window.isSecureContext === true &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

// iOS and iPadOS only offer push to the web app added to the Home Screen;
// Safari itself has navigator.standalone false there, other browsers none.
// The touch check leaves out Safari on a Mac, where push works in the tab.
export const iosOutsideHomeScreenApp = () => {
  if (typeof navigator === "undefined") return false;
  const standalone = (navigator as Navigator & { standalone?: boolean })
    .standalone;
  return (
    standalone !== undefined && standalone !== true && navigator.maxTouchPoints > 0
  );
};

// applicationServerKey wants the raw bytes of the base64url key
const keyBytes = (base64url: string) => {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

export const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
};

/**
 * Asks for the notification permission and, once granted, subscribes this
 * browser to Web Push and sends the subscription to the server. Call it
 * straight from a click: Safari only asks inside a user gesture, so the
 * permission comes first, before anything is awaited. Resolves to the
 * permission the browser ended with.
 */
export const subscribeThisDevice = async (
  vapidPublicKey?: string
): Promise<NotificationPermission> => {
  const granted =
    Notification.permission === "granted"
      ? "granted"
      : await Notification.requestPermission();
  if (granted !== "granted") return granted;

  await navigator.serviceWorker.register(SERVICE_WORKER_URL);
  const registration = await navigator.serviceWorker.ready;
  const key =
    vapidPublicKey ??
    (await pushSubscriptionsService.vapidPublicKey()).vapid_public_key;
  // One made with an older key (SECRET_KEY_BASE changed) can't be reused
  await (await registration.pushManager.getSubscription())?.unsubscribe();
  const subscription = await registration.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: keyBytes(key),
  });
  await pushSubscriptionsService.subscribe(subscription.toJSON());
  return granted;
};
