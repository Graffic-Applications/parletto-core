import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { pushSubscriptionsService } from "../../lib/services/pushSubscriptions";

const SERVICE_WORKER_URL = "/service-worker.js";

// Push needs a secure context (HTTPS, or localhost) and the three APIs
export const webPushSupported = () =>
  typeof window !== "undefined" &&
  window.isSecureContext === true &&
  "serviceWorker" in navigator &&
  "PushManager" in window &&
  "Notification" in window;

// applicationServerKey wants the raw bytes of the base64url key
const keyBytes = (base64url: string) => {
  const base64 = (base64url + "=".repeat((4 - (base64url.length % 4)) % 4))
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
};

const currentSubscription = async () => {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
};

/**
 * "Notify me on this device when Parletto is closed" (PCORE-285): registers
 * the service worker, asks for permission and subscribes this browser to Web
 * Push. On is "this browser holds a subscription and may show
 * notifications"; that subscription is sent again on every visit, so it
 * follows whoever is signed in and comes back after a logout removed it.
 */
export const WebPushSection: React.FC = () => {
  const [supported] = useState(webPushSupported);
  const [permission, setPermission] = useState<NotificationPermission>(() =>
    supported ? Notification.permission : "default"
  );
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!supported || Notification.permission !== "granted") return;

    let cancelled = false;
    currentSubscription()
      .then((subscription) => {
        if (cancelled || !subscription) return;
        setEnabled(true);
        return pushSubscriptionsService.subscribe(subscription.toJSON());
      })
      .catch((error) => console.error("Error checking push subscription:", error));
    return () => {
      cancelled = true;
    };
  }, [supported]);

  const turnOn = async () => {
    const granted =
      Notification.permission === "granted"
        ? "granted"
        : await Notification.requestPermission();
    setPermission(granted);
    if (granted !== "granted") return;

    await navigator.serviceWorker.register(SERVICE_WORKER_URL);
    const registration = await navigator.serviceWorker.ready;
    const { vapid_public_key } = await pushSubscriptionsService.vapidPublicKey();
    // One made with an older key (SECRET_KEY_BASE changed) can't be reused
    await (await registration.pushManager.getSubscription())?.unsubscribe();
    const subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(vapid_public_key),
    });
    await pushSubscriptionsService.subscribe(subscription.toJSON());
    setEnabled(true);
    toast.success("This device will be notified when Parletto is closed");
  };

  const turnOff = async () => {
    const subscription = await currentSubscription();
    if (subscription) {
      await pushSubscriptionsService.unsubscribe(subscription.endpoint);
      await subscription.unsubscribe();
    }
    setEnabled(false);
    toast.success("This device won't be notified when Parletto is closed");
  };

  const toggle = async (on: boolean) => {
    setSaving(true);
    try {
      await (on ? turnOn() : turnOff());
    } catch (error) {
      console.error("Error updating push subscription:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section
      aria-labelledby="web-push-heading"
      className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
    >
      <h3
        id="web-push-heading"
        className="text-lg font-semibold text-gray-900 mb-2"
      >
        When Parletto is closed
      </h3>
      {supported ? (
        <div className="flex items-start gap-3">
          <input
            type="checkbox"
            id="web_push_enabled"
            checked={enabled && permission === "granted"}
            disabled={saving || permission === "denied"}
            onChange={(e) => toggle(e.target.checked)}
            className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
          />
          <label htmlFor="web_push_enabled" className="text-sm">
            <span className="block font-medium text-gray-700">
              Notify me on this device when Parletto is closed
            </span>
            <span className="block text-gray-500">
              {permission === "denied"
                ? "Notifications are blocked for Parletto in this browser. Allow them in your browser settings to turn this on."
                : "Only this browser on this device. Notifications go through your browser vendor's push service."}
            </span>
          </label>
        </div>
      ) : (
        <p className="text-sm">
          <span className="block font-medium text-gray-700">
            Notify me on this device when Parletto is closed
          </span>
          <span className="block text-gray-500" role="status">
            Needs HTTPS and a browser that supports push
          </span>
        </p>
      )}
    </section>
  );
};
