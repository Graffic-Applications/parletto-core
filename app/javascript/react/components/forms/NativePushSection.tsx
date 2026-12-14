import React, { useEffect, useState } from "react";
import { toast } from "sonner";
import { ApiError } from "../../lib/api";
import { useAuth } from "../../contexts/AuthContext";
import { nativePushDevicesService } from "../../lib/services/nativePushDevices";
import {
  nativePushBuildAvailable,
  nativePushPermission,
  nativePushPlatform,
  registerNativePush,
  requestNativePushPermission,
  storedNativePushToken,
  unregisterNativePush,
} from "../../lib/utils/nativePush";
import { rememberNotificationsPromptDismissed } from "../../lib/utils/notificationsPrompt";
import { Button } from "../ui";

const LABEL = "Notify me on this device when the app is in the background";
const TEST_SENT = "Sent. It should appear in a moment.";
const NOT_REGISTERED =
  "This device is no longer registered. Turn the switch off and on again.";

// Why the switch can't be offered, or null when it can
type Unavailable = "update" | "server" | "build" | null;

const UNAVAILABLE: Record<Exclude<Unavailable, null>, string> = {
  update: "Update the Parletto app to get notifications on this device.",
  server: "This Parletto server isn't set up to send notifications to the app.",
  build: "This build of the app can't receive notifications.",
};

const testError = (error: unknown) => {
  if (error instanceof ApiError && error.status === 429) {
    return "Too many test notifications. Try again in a minute.";
  }
  if (error instanceof ApiError && error.status === 404) return NOT_REGISTERED;
  if (error instanceof ApiError && error.status > 0) return error.message;
  return "Couldn't send the test notification. Please try again.";
};

/**
 * Settings → Notifications inside the iOS or Android app: "Notify me on
 * this device when the app is in the background". Turning it on asks the
 * operating system for permission, registers with APNs or FCM and sends the
 * token to the server; the server then pushes by the same rules as Web Push.
 * Only offered when the server has keys for this platform and the build can
 * register.
 */
export const NativePushSection: React.FC = () => {
  const { user } = useAuth();
  const userId = user?.id;
  const [platform] = useState(nativePushPlatform);
  const [unavailable, setUnavailable] = useState<Unavailable | "checking">(
    platform ? "checking" : "update"
  );
  const [permission, setPermission] = useState<string>("prompt");
  const [enabled, setEnabled] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const on = enabled && permission === "granted";

  useEffect(() => {
    if (!platform || !userId) return;

    let cancelled = false;
    const check = () =>
      Promise.all([
        nativePushDevicesService.platforms(),
        nativePushBuildAvailable(),
        nativePushPermission(),
      ]);
    (async () => {
      try {
        // Once more if the app didn't answer while the page was loading
        const [{ platforms }, buildAvailable, current] = await check().catch(check);
        if (cancelled) return;
        setPermission(current);
        setEnabled(!!storedNativePushToken(userId));
        if (!platforms.includes(platform)) setUnavailable("server");
        else if (!buildAvailable) setUnavailable("build");
        else setUnavailable(null);
      } catch (error) {
        console.error("Error checking native push:", error);
        if (!cancelled) setUnavailable("server");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [platform, userId]);

  const turnOn = async (id: number) => {
    const granted =
      permission === "granted" ? "granted" : await requestNativePushPermission();
    setPermission(granted);
    if (granted !== "granted") return;

    await registerNativePush(id);
    setEnabled(true);
    toast.success("This device will be notified when the app is in the background");
  };

  const turnOff = async (id: number) => {
    await unregisterNativePush(id);
    // Permission stays granted: without this the pop-up would offer it again
    rememberNotificationsPromptDismissed();
    setEnabled(false);
    toast.success("This device won't be notified when the app is in the background");
  };

  const toggle = async (turningOn: boolean) => {
    if (!userId) return;
    setSaving(true);
    setTestResult(null);
    try {
      await (turningOn ? turnOn(userId) : turnOff(userId));
    } catch (error) {
      console.error("Error updating native push:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  const sendTest = async () => {
    const token = userId ? storedNativePushToken(userId) : null;
    setTesting(true);
    setTestResult(null);
    try {
      if (!token) {
        setTestResult({ ok: false, text: NOT_REGISTERED });
        return;
      }
      await nativePushDevicesService.sendTest(token);
      setTestResult({ ok: true, text: TEST_SENT });
    } catch (error) {
      setTestResult({ ok: false, text: testError(error) });
    } finally {
      setTesting(false);
    }
  };

  return (
    <section
      aria-labelledby="app-notifications-heading"
      className="bg-white border border-gray-200 rounded-lg p-6"
    >
      <h3
        id="app-notifications-heading"
        className="text-lg font-semibold text-gray-900 mb-2"
      >
        Notifications on this device
      </h3>
      {unavailable === null ? (
        <>
          <div className="flex items-start gap-3">
            <input
              type="checkbox"
              id="native_push_enabled"
              checked={on}
              disabled={saving || permission === "denied"}
              onChange={(e) => toggle(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
            />
            <label htmlFor="native_push_enabled" className="text-sm">
              <span className="block font-medium text-gray-700">{LABEL}</span>
              <span className="block text-gray-500">
                {permission === "denied"
                  ? "Notifications are blocked for Parletto. Allow them in this device's Settings to turn this on."
                  : "New messages in channels on \"All messages\", direct messages, mentions and thread replies, while you're not looking at the app."}
              </span>
            </label>
          </div>
          {on && (
            <div className="mt-4 ml-7">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={testing || saving}
                onClick={sendTest}
              >
                {testing ? "Sending..." : "Send a test notification"}
              </Button>
              {testResult && (
                <p
                  role="status"
                  className={`mt-2 text-sm ${testResult.ok ? "text-gray-600" : "text-red-600"}`}
                >
                  {testResult.text}
                </p>
              )}
            </div>
          )}
        </>
      ) : (
        <p className="text-sm">
          <span className="block font-medium text-gray-700">{LABEL}</span>
          <span className="block text-gray-500" role="status">
            {unavailable === "checking" ? "Checking..." : UNAVAILABLE[unavailable]}
          </span>
        </p>
      )}
    </section>
  );
};
