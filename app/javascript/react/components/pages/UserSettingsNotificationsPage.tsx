import React, { useState, useEffect, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { getHelpLinks } from "../../lib/utils/browser_detection";
import { inNativeShell } from "../../lib/utils/nativeShell";
import { iosOutsideHomeScreenApp } from "../../lib/utils/webPush";
import { PageHeader } from "../layout/PageHeader";
import { toast } from "sonner";
import { useAuth } from "../../contexts/AuthContext";
import { usersService } from "../../lib/services/users";
import { useNotificationsPause } from "../../lib/hooks/useNotificationsPause";
import {
  NOTIFICATION_PAUSE_PRESETS,
  formatNotificationsPausedUntil,
} from "../../lib/utils/notificationPausePresets";
import { NotificationKeywordsSection } from "../forms/NotificationKeywordsSection";
import { WebPushSection } from "../forms/WebPushSection";
import { NativePushSection } from "../forms/NativePushSection";
import { NotificationScheduleSection } from "../forms/NotificationScheduleSection";
import { playNotificationSound } from "../../lib/utils/notificationSound";

export const UserSettingsNotificationsPage: React.FC = () => {
  const navigate = useNavigate();
  const [notificationStatus, setNotificationStatus] =
    useState<string>("Checking...");
  const [statusMessage, setStatusMessage] = useState<string>("");
  const [showRequestButton, setShowRequestButton] = useState(false);
  const [showHelpLinks, setShowHelpLinks] = useState(false);
  const { user, refreshUser } = useAuth();
  const [savingPresence, setSavingPresence] = useState(false);
  const [savingAwayDigest, setSavingAwayDigest] = useState(false);
  const [savingSound, setSavingSound] = useState(false);
  const [savingPreviews, setSavingPreviews] = useState(false);
  // No SMTP on the server: the away email is never sent (AwayDigestJob)
  const mailOff = user?.mail_configured === false;
  const {
    pausedUntil,
    pausedBySchedule,
    pause,
    resume,
    saving: savingPause,
  } = useNotificationsPause();

  useEffect(() => {
    checkNotificationPermission();
  }, []);

  const checkNotificationPermission = () => {
    if (!("Notification" in window)) {
      // Safari on an iPhone or iPad: supported, from the Home Screen app
      if (iosOutsideHomeScreenApp()) {
        setNotificationStatus("Not Enabled");
        setStatusMessage(
          "On an iPhone or iPad, notifications work in the Home Screen app: tap Share, then Add to Home Screen, and open Parletto from there."
        );
        setShowHelpLinks(false);
        return;
      }
      setNotificationStatus("Not Supported");
      setStatusMessage("Your browser does not support notifications.");
      setShowHelpLinks(true);
      return;
    }

    const permission = Notification.permission;

    if (permission === "granted") {
      setNotificationStatus("Enabled");
      setStatusMessage("");
      setShowRequestButton(false);
      setShowHelpLinks(false);
    } else if (permission === "denied") {
      setNotificationStatus("Disabled");
      setStatusMessage(
        "Browser notifications are blocked. Please enable them in your browser settings."
      );
      setShowRequestButton(false);
      setShowHelpLinks(true);
    } else {
      setNotificationStatus("Not Enabled");
      setStatusMessage(
        "Click the button below to enable browser notifications."
      );
      setShowRequestButton(true);
      setShowHelpLinks(false);
    }
  };

  const requestPermission = async () => {
    if (!("Notification" in window)) {
      toast.error("Your browser does not support notifications.");
      return;
    }

    try {
      const permission = await Notification.requestPermission();

      if (permission === "granted") {
        setNotificationStatus("Enabled");
        setStatusMessage("");
        setShowRequestButton(false);
        setShowHelpLinks(false);
      } else {
        setNotificationStatus("Disabled");
        setStatusMessage(
          "Permission denied. Please enable notifications in your browser settings."
        );
        setShowRequestButton(false);
        setShowHelpLinks(true);
      }
    } catch (error) {
      console.error("Error requesting notification permission:", error);
      setStatusMessage("Failed to request notification permission.");
    }
  };

  const helpLinks = useMemo(() => getHelpLinks(), []);
  const inApp = useMemo(() => inNativeShell(), []);

  // Saved as soon as it is ticked: other members see the change at once
  const updatePresenceVisible = async (presenceVisible: boolean) => {
    setSavingPresence(true);
    try {
      await usersService.update({ presence_visible: presenceVisible });
      await refreshUser();
      toast.success(
        presenceVisible
          ? "Others can see when you're online"
          : "Others no longer see when you're online"
      );
    } catch (error) {
      console.error("Error updating presence setting:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSavingPresence(false);
    }
  };

  const updateNotificationSound = async (enabled: boolean) => {
    setSavingSound(true);
    try {
      await usersService.update({ notification_sound: enabled });
      await refreshUser();
      toast.success(
        enabled
          ? "Notifications will play a sound"
          : "Notifications won't play a sound"
      );
    } catch (error) {
      console.error("Error updating sound setting:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSavingSound(false);
    }
  };

  const updateNotificationPreviews = async (enabled: boolean) => {
    setSavingPreviews(true);
    try {
      await usersService.update({ notification_previews: enabled });
      await refreshUser();
      toast.success(
        enabled
          ? "Notifications will include a preview of the message"
          : "Notifications won't include the message's text"
      );
    } catch (error) {
      console.error("Error updating preview setting:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSavingPreviews(false);
    }
  };

  const updateAwayDigestEnabled = async (enabled: boolean) => {
    setSavingAwayDigest(true);
    try {
      await usersService.update({ away_digest_enabled: enabled });
      await refreshUser();
      toast.success(
        enabled
          ? "You'll get an email about unread DMs and mentions when you're away"
          : "No more emails about unread DMs and mentions"
      );
    } catch (error) {
      console.error("Error updating email setting:", error);
      toast.error("Failed to update the setting. Please try again.");
    } finally {
      setSavingAwayDigest(false);
    }
  };

  return (
    <div className="p-6">
      <div className="max-w-4xl">
        <PageHeader
          title="Notifications"
          description="Manage your notification preferences."
          onBack={() => navigate("/user/settings")}
          backAriaLabel="Back to settings"
        />

        {/* The app's web view has neither browser notifications nor Web Push;
            it gets native push instead */}
        {inApp ? (
          <NativePushSection />
        ) : (
          <>
            <div className="bg-white border border-gray-200 rounded-lg p-6">
              <div className="mb-4">
                <h3 className="text-lg font-semibold text-gray-900 mb-2">
                  Browser Notifications
                </h3>
                <p className="text-sm text-gray-600 mb-4">
                  Get notified when you receive new messages, mentions, or direct
                  messages, even when you're not actively viewing the app.
                </p>
              </div>

              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                      <span className="text-sm font-medium text-gray-700">
                        Status:
                      </span>
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          notificationStatus === "Enabled"
                            ? "bg-green-100 text-green-800"
                            : notificationStatus === "Disabled" ||
                              notificationStatus === "Not Supported"
                            ? "bg-error/10 text-error"
                            : "bg-gray-100 text-gray-800"
                        }`}
                      >
                        {notificationStatus}
                      </span>
                    </div>
                    {statusMessage && (
                      <p className="text-sm text-gray-600">{statusMessage}</p>
                    )}
                    {notificationStatus === "Enabled" && (
                      <p className="text-sm text-parletto-plum">
                        Browser notifications are enabled. You'll receive
                        notifications for new messages, mentions, and direct
                        messages.
                      </p>
                    )}
                  </div>
                </div>

                {showRequestButton && (
                  <div>
                    <button
                      onClick={requestPermission}
                      className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white font-medium py-2 px-4 rounded-md transition-colors"
                    >
                      Enable Browser Notifications
                    </button>
                  </div>
                )}

                {showHelpLinks && (
                  <div className="mt-4 pt-4 border-t border-gray-200">
                    <p className="text-sm font-medium text-gray-700 mb-3">
                      Need help enabling notifications?
                    </p>
                    <div className="space-y-2">
                      {helpLinks.browserHelpUrl && (
                        <div className="flex items-center gap-2">
                          <svg
                            className="w-4 h-4 text-gray-400"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M21 12a9 9 0 01-9 9m9-9a9 9 0 00-9-9m9 9H3m9 9a9 9 0 01-9-9m9 9c1.657 0 3-4.03 3-9s-1.343-9-3-9m0 18c-1.657 0-3-4.03-3-9s1.343-9 3-9m-9 9a9 9 0 019-9"
                            ></path>
                          </svg>
                          <span className="text-sm text-gray-600">Browser:</span>
                          <a
                            href={helpLinks.browserHelpUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-parletto-plum hover:text-parletto-plum/90 hover:underline"
                          >
                            Enable notifications in {helpLinks.browserName}
                          </a>
                        </div>
                      )}
                      {helpLinks.osHelpUrl && (
                        <div className="flex items-center gap-2">
                          <svg
                            className="w-4 h-4 text-gray-400"
                            fill="none"
                            stroke="currentColor"
                            viewBox="0 0 24 24"
                          >
                            <path
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              strokeWidth="2"
                              d="M9.75 17L9 20l-1 1h8l-1-1-.75-3M3 13h18M5 17h14a2 2 0 002-2V5a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"
                            ></path>
                          </svg>
                          <span className="text-sm text-gray-600">
                            Operating System:
                          </span>
                          <a
                            href={helpLinks.osHelpUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-sm text-parletto-plum hover:text-parletto-plum/90 hover:underline"
                          >
                            Enable notifications in {helpLinks.osName}
                          </a>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Web Push on this device */}
            <WebPushSection />

            {/* The notification sound (useBrowserNotifications). The apps
                play the system sound with their push. */}
            <section
              aria-labelledby="notification-sound-heading"
              className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
            >
              <h3
                id="notification-sound-heading"
                className="text-lg font-semibold text-gray-900 mb-4"
              >
                Sound
              </h3>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <label
                  htmlFor="user_notification_sound"
                  className="flex flex-1 min-w-0 items-start gap-3"
                >
                  <input
                    type="checkbox"
                    id="user_notification_sound"
                    name="user[notification_sound]"
                    checked={user?.notification_sound !== false}
                    disabled={!user || savingSound}
                    onChange={(e) => updateNotificationSound(e.target.checked)}
                    className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
                  />
                  <span className="text-sm">
                    <span className="block font-medium text-gray-700">
                      Play a sound for notifications
                    </span>
                    <span className="block text-gray-500">
                      A short chime in this browser for mentions, direct
                      messages and channels set to All messages. Not while
                      notifications are paused, or for the conversation
                      you're looking at.
                    </span>
                  </span>
                </label>
                <button
                  type="button"
                  onClick={playNotificationSound}
                  className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium py-2 px-4 rounded-md transition-colors"
                >
                  Preview
                </button>
              </div>
            </section>
          </>
        )}

        {/* Message previews: every device's notifications, the apps' push
            too (WebPushJob, NotificationPreview) */}
        <section
          aria-labelledby="notification-previews-heading"
          className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
        >
          <h3
            id="notification-previews-heading"
            className="text-lg font-semibold text-gray-900 mb-4"
          >
            Message previews
          </h3>
          <label
            htmlFor="user_notification_previews"
            className="flex items-start gap-3"
          >
            <input
              type="checkbox"
              id="user_notification_previews"
              name="user[notification_previews]"
              checked={user?.notification_previews !== false}
              disabled={!user || savingPreviews}
              onChange={(e) => updateNotificationPreviews(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
            />
            <span className="text-sm">
              <span className="block font-medium text-gray-700">
                Include a preview of the message in each notification
              </span>
              <span className="block text-gray-500">
                Turn this off to keep message text off your lock screen and
                desktop: notifications on all your devices then say only who
                wrote and where, such as "New message from Ana in #design".
              </span>
            </span>
          </label>
        </section>

        {/* Pause notifications */}
        <section
          aria-labelledby="pause-notifications-heading"
          className="bg-white border border-gray-200 rounded-lg p-6 mt-6"
        >
          <h3
            id="pause-notifications-heading"
            className="text-lg font-semibold text-gray-900 mb-2"
          >
            Pause notifications
          </h3>
          {pausedUntil ? (
            <div className="flex flex-wrap items-center gap-3">
              <p className="text-sm text-gray-700" role="status">
                {formatNotificationsPausedUntil(pausedUntil, {
                  bySchedule: pausedBySchedule,
                })}
              </p>
              {/* Resume can't end the schedule's pause; the schedule can */}
              {!pausedBySchedule && (
                <button
                  type="button"
                  onClick={resume}
                  disabled={savingPause}
                  className="bg-parletto-plum hover:bg-parletto-plum/90 text-off-white text-sm font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
                >
                  Resume
                </button>
              )}
            </div>
          ) : (
            <>
              <p className="text-sm text-gray-600 mb-4">
                No browser notifications for a while, on any of your devices.
                Unread badges still count as usual.
              </p>
              <div className="flex flex-wrap gap-2">
                {NOTIFICATION_PAUSE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => pause(preset.until(new Date()))}
                    disabled={!user || savingPause}
                    className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-sm font-medium py-2 px-4 rounded-md transition-colors disabled:opacity-50"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>

        {/* Allow notifications only on some days and hours */}
        <NotificationScheduleSection />

        {/* The away email (AwayDigestJob) */}
        <div className="bg-white border border-gray-200 rounded-lg p-6 mt-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">Email</h3>
          <label
            htmlFor="user_away_digest_enabled"
            className="flex items-start gap-3"
          >
            <input
              type="checkbox"
              id="user_away_digest_enabled"
              name="user[away_digest_enabled]"
              checked={user?.away_digest_enabled !== false}
              disabled={!user || savingAwayDigest || mailOff}
              onChange={(e) => updateAwayDigestEnabled(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
            />
            <span className="text-sm">
              <span className="block font-medium text-gray-700">
                Email me about unread DMs and mentions when I'm away
              </span>
              <span className="block text-gray-500">
                When you haven't opened Parletto for a while and no
                notification reached your devices, each organization sends
                one email listing what you missed.
              </span>
              {mailOff && (
                <span
                  className="block mt-1 text-yellow-700"
                  data-testid="away-digest-mail-off"
                >
                  Email is not configured on this server, so these emails are
                  not sent. Ask the person who runs it to set up SMTP.
                </span>
              )}
            </span>
          </label>
        </div>

        {/* Notification keywords */}
        <NotificationKeywordsSection />

        <div className="bg-white border border-gray-200 rounded-lg p-6 mt-6">
          <h3 className="text-lg font-semibold text-gray-900 mb-4">Presence</h3>
          <label
            htmlFor="user_presence_visible"
            className="flex items-start gap-3"
          >
            <input
              type="checkbox"
              id="user_presence_visible"
              name="user[presence_visible]"
              checked={user?.presence_visible !== false}
              disabled={!user || savingPresence}
              onChange={(e) => updatePresenceVisible(e.target.checked)}
              className="mt-1 h-4 w-4 rounded border-gray-300 accent-parletto-plum"
            />
            <span className="text-sm">
              <span className="block font-medium text-gray-700">
                Show when I'm online
              </span>
              <span className="block text-gray-500">
                Members of your organizations see a green dot next to your
                name while you have Parletto open.
              </span>
            </span>
          </label>
        </div>
      </div>
    </div>
  );
};
