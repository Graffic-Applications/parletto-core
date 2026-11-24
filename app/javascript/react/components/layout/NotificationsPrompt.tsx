import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, Share } from "lucide-react";
import { pushSubscriptionsService } from "../../lib/services/pushSubscriptions";
import {
  currentSubscription,
  iosOutsideHomeScreenApp,
  subscribeThisDevice,
  webPushSupported,
} from "../../lib/utils/webPush";
import { inNativeShell } from "../../lib/utils/nativeShell";
import { Button } from "../ui";

// Per browser, not per user: it is this device's notifications
export const NOTIFICATIONS_PROMPT_DISMISSED_KEY =
  "parletto.notificationsPrompt.dismissed";

const dismissed = () => {
  try {
    return localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
};

const rememberDismissed = () => {
  try {
    localStorage.setItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY, "1");
  } catch {
    // Private mode without storage: it shows again on the next visit
  }
};

// Only where turning it on can work: push supported, the permission not
// asked yet, not the iOS and Android apps (they have their own push), and
// not already turned down on this device
const mayOffer = () =>
  webPushSupported() &&
  !inNativeShell() &&
  !iosOutsideHomeScreenApp() &&
  Notification.permission === "default" &&
  !dismissed();

// Safari on an iPhone or iPad can't ask at all: the way there is the Home
// Screen app, so the card says how to add it instead
const mayExplainHomeScreen = () =>
  iosOutsideHomeScreenApp() && !inNativeShell() && !dismissed();

/**
 * A card in the sidebar that offers notifications to someone who never
 * opened Settings → Notifications, once per device. "Turn on" asks
 * for the browser's permission and subscribes this device to Web Push in the
 * same click, which also lets the open tab show its own pop-ups. "Not now"
 * hides it on this device for good.
 */
export const NotificationsPrompt: React.FC = () => {
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [hidden, setHidden] = useState(false);
  const [saving, setSaving] = useState(false);
  const [homeScreenHint, setHomeScreenHint] = useState(false);

  // Shown once the server's key is in and the browser holds no subscription
  useEffect(() => {
    let cancelled = false;
    // Only when the server sends Web Push at all
    if (mayExplainHomeScreen()) {
      pushSubscriptionsService
        .vapidPublicKey()
        .then(({ vapid_public_key }) => {
          if (!cancelled && vapid_public_key) setHomeScreenHint(true);
        })
        .catch((error) => console.error("Error checking push support:", error));
      return () => {
        cancelled = true;
      };
    }
    if (!mayOffer()) return;

    Promise.all([pushSubscriptionsService.vapidPublicKey(), currentSubscription()])
      .then(([{ vapid_public_key }, subscription]) => {
        if (!cancelled && vapid_public_key && !subscription) {
          setVapidPublicKey(vapid_public_key);
        }
      })
      .catch((error) => console.error("Error checking push support:", error));
    return () => {
      cancelled = true;
    };
  }, []);

  if ((!vapidPublicKey && !homeScreenHint) || hidden) return null;

  const hide = () => {
    rememberDismissed();
    setHidden(true);
  };

  if (homeScreenHint) {
    return (
      <section
        aria-labelledby="notifications-prompt-heading"
        data-notifications-prompt
        data-home-screen-hint
        className="mx-4 mb-3 rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-3"
      >
        <div className="flex items-start gap-2">
          <Bell className="w-4 h-4 mt-0.5 shrink-0 text-parletto-plum" aria-hidden="true" />
          <div className="min-w-0">
            <h2
              id="notifications-prompt-heading"
              className="text-sm font-semibold text-gray-900"
            >
              Get notifications on this phone
            </h2>
            <p className="text-xs text-gray-600">
              Tap Share <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden="true" />,
              then Add to Home Screen, and open Parletto from your Home
              Screen. You can turn on notifications there.
            </p>
          </div>
        </div>
        <div className="mt-2 flex gap-2">
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-11 md:h-9"
            onClick={hide}
          >
            Got it
          </Button>
        </div>
      </section>
    );
  }

  if (!vapidPublicKey) return null;

  const turnOn = async () => {
    setSaving(true);
    try {
      const permission = await subscribeThisDevice(vapidPublicKey);
      if (permission === "granted") {
        toast.success("This device will be notified about new messages");
      }
    } catch (error) {
      console.error("Error turning on notifications:", error);
      toast.error(
        "Couldn't turn on notifications. Try again in Settings → Notifications."
      );
    } finally {
      setSaving(false);
      // Asked once: allowed, blocked or the browser's question closed
      hide();
    }
  };

  return (
    <section
      aria-labelledby="notifications-prompt-heading"
      data-notifications-prompt
      className="mx-4 mb-3 rounded-lg border border-parletto-plum/20 bg-parletto-plum/5 p-3"
    >
      <div className="flex items-start gap-2">
        <Bell className="w-4 h-4 mt-0.5 shrink-0 text-parletto-plum" aria-hidden="true" />
        <div className="min-w-0">
          <h2
            id="notifications-prompt-heading"
            className="text-sm font-semibold text-gray-900"
          >
            Turn on notifications
          </h2>
          <p className="text-xs text-gray-600">
            Hear about new messages on this device, even when Parletto is
            closed.
          </p>
        </div>
      </div>
      <div className="mt-2 flex gap-2">
        <Button
          type="button"
          size="sm"
          className="h-11 md:h-9"
          disabled={saving}
          onClick={turnOn}
        >
          {saving ? "Turning on..." : "Turn on"}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="h-11 md:h-9"
          disabled={saving}
          onClick={hide}
        >
          Not now
        </Button>
      </div>
      <p className="mt-2 text-xs text-gray-500">
        You can change this any time in{" "}
        <Link
          to="/user/settings/notifications"
          className="text-parletto-plum hover:underline"
        >
          Settings → Notifications
        </Link>
        .
      </p>
    </section>
  );
};
