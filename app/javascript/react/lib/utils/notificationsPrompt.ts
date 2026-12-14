/**
 * Whether the "Turn on notifications" pop-up was answered on this device:
 * per browser or app install, not per user, since it is this device's
 * notifications. Turning notifications on or off in Settings counts too.
 */
export const NOTIFICATIONS_PROMPT_DISMISSED_KEY =
  "parletto.notificationsPrompt.dismissed";

export const notificationsPromptDismissed = (): boolean => {
  try {
    return localStorage.getItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY) !== null;
  } catch {
    return false;
  }
};

export const rememberNotificationsPromptDismissed = (): void => {
  try {
    localStorage.setItem(NOTIFICATIONS_PROMPT_DISMISSED_KEY, "1");
  } catch {
    // Private mode without storage: it shows again on the next visit
  }
};
