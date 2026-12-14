import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Bell, Share } from "lucide-react";
import { useAuth } from "../../contexts/AuthContext";
import { pushSubscriptionsService } from "../../lib/services/pushSubscriptions";
import { nativePushDevicesService } from "../../lib/services/nativePushDevices";
import {
  currentSubscription,
  iosOutsideHomeScreenApp,
  subscribeThisDevice,
  webPushSupported,
} from "../../lib/utils/webPush";
import {
  nativePushBuildAvailable,
  nativePushPermission,
  nativePushPlatform,
  registerNativePush,
  requestNativePushPermission,
  storedNativePushToken,
} from "../../lib/utils/nativePush";
import { inNativeShell } from "../../lib/utils/nativeShell";
import {
  notificationsPromptDismissed,
  rememberNotificationsPromptDismissed,
} from "../../lib/utils/notificationsPrompt";
import { Button } from "../ui";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";

export { NOTIFICATIONS_PROMPT_DISMISSED_KEY } from "../../lib/utils/notificationsPrompt";

type Offer =
  | { kind: "web"; vapidPublicKey: string }
  | { kind: "native"; userId: number; granted: boolean }
  | { kind: "homeScreen" };

// Only where turning it on can work: Web Push supported, the permission not
// asked yet, not the iOS and Android apps (they have their own push)
const mayOfferWeb = () =>
  webPushSupported() &&
  !inNativeShell() &&
  !iosOutsideHomeScreenApp() &&
  Notification.permission === "default";

// Safari on an iPhone or iPad can't ask at all: the way there is the Home
// Screen app, so the pop-up says how to add it instead
const mayExplainHomeScreen = () => iosOutsideHomeScreenApp() && !inNativeShell();

const webOffer = async (): Promise<Offer | null> => {
  if (mayExplainHomeScreen()) {
    // Only when the server sends Web Push at all
    const { vapid_public_key } = await pushSubscriptionsService.vapidPublicKey();
    return vapid_public_key ? { kind: "homeScreen" } : null;
  }
  if (!mayOfferWeb()) return null;
  const [{ vapid_public_key }, subscription] = await Promise.all([
    pushSubscriptionsService.vapidPublicKey(),
    currentSubscription(),
  ]);
  return vapid_public_key && !subscription
    ? { kind: "web", vapidPublicKey: vapid_public_key }
    : null;
};

// Inside the app: the server has keys for this platform, the build can
// register, the user hasn't opted in on this device and the operating
// system's permission wasn't refused. Android before 13 grants it without
// asking, so "granted" alone doesn't mean they turned it on.
const nativeOffer = async (userId: number): Promise<Offer | null> => {
  const platform = nativePushPlatform();
  if (!platform || storedNativePushToken(userId)) return null;
  const check = () =>
    Promise.all([
      nativePushDevicesService.platforms(),
      nativePushBuildAvailable(),
      nativePushPermission(),
    ]);
  // Once more if the app didn't answer while the page was loading
  const [{ platforms }, buildAvailable, permission] = await check().catch(check);
  if (!platforms.includes(platform) || !buildAvailable || permission === "denied") {
    return null;
  }
  return { kind: "native", userId, granted: permission === "granted" };
};

/**
 * A small pop-up after signing in that offers notifications once per
 * device: Web Push in a browser, APNs or FCM in the iOS and Android apps.
 * Nothing asks the browser or the operating system until "Turn on" is
 * tapped, which then runs the same steps as Settings → Notifications.
 * "Not now" (or closing it) keeps it away on this device for good.
 */
export const NotificationsPrompt: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const [offer, setOffer] = useState<Offer | null>(null);
  const [hidden, setHidden] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!userId || notificationsPromptDismissed()) return;
    let cancelled = false;
    (inNativeShell() ? nativeOffer(userId) : webOffer())
      .then((found) => {
        if (!cancelled) setOffer(found);
      })
      .catch((error) => console.error("Error checking push support:", error));
    return () => {
      cancelled = true;
    };
  }, [userId]);

  if (!offer) return null;

  const hide = () => {
    rememberNotificationsPromptDismissed();
    setHidden(true);
  };

  const turnOnWeb = async (vapidPublicKey: string) => {
    const permission = await subscribeThisDevice(vapidPublicKey);
    if (permission === "granted") {
      toast.success("This device will be notified about new messages");
    }
  };

  const turnOnNative = async (id: number, granted: boolean) => {
    const permission = granted ? "granted" : await requestNativePushPermission();
    if (permission !== "granted") return;
    await registerNativePush(id);
    toast.success("This device will be notified when the app is in the background");
  };

  const turnOn = async () => {
    setSaving(true);
    try {
      if (offer.kind === "web") await turnOnWeb(offer.vapidPublicKey);
      if (offer.kind === "native") await turnOnNative(offer.userId, offer.granted);
    } catch (error) {
      console.error("Error turning on notifications:", error);
      toast.error(
        "Couldn't turn on notifications. Try again in Settings → Notifications."
      );
    } finally {
      setSaving(false);
      // Asked once: allowed, blocked or the question closed
      hide();
    }
  };

  const homeScreen = offer.kind === "homeScreen";

  return (
    <Dialog
      open={!hidden}
      onOpenChange={(open) => {
        if (!open && !saving) hide();
      }}
    >
      <DialogContent
        showClose={false}
        data-notifications-prompt
        data-home-screen-hint={homeScreen || undefined}
        className="max-w-[calc(100%-2rem)] sm:max-w-sm rounded-lg"
      >
        <DialogHeader className="items-center sm:items-start">
          <Bell className="w-6 h-6 text-parletto-plum" aria-hidden="true" />
          <DialogTitle>
            {homeScreen ? "Get notifications on this phone" : "Turn on notifications"}
          </DialogTitle>
          <DialogDescription>
            {homeScreen ? (
              <>
                Tap Share <Share className="inline w-3.5 h-3.5 -mt-0.5" aria-hidden="true" />,
                then Add to Home Screen, and open Parletto from your Home
                Screen. You can turn on notifications there.
              </>
            ) : (
              "Hear about new messages on this device, even when Parletto is closed."
            )}
          </DialogDescription>
        </DialogHeader>
        {!homeScreen && (
          <p className="text-xs text-gray-500 text-center sm:text-left">
            You can change this any time in{" "}
            <Link
              to="/user/settings/notifications"
              onClick={hide}
              className="text-parletto-plum hover:underline"
            >
              Settings → Notifications
            </Link>
            .
          </p>
        )}
        <DialogFooter className="gap-2 sm:gap-0">
          {homeScreen ? (
            <Button type="button" className="h-11 md:h-9" onClick={hide}>
              Got it
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="ghost"
                className="h-11 md:h-9"
                disabled={saving}
                onClick={hide}
              >
                Not now
              </Button>
              <Button
                type="button"
                className="h-11 md:h-9"
                disabled={saving}
                onClick={turnOn}
              >
                {saving ? "Turning on..." : "Turn on"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
