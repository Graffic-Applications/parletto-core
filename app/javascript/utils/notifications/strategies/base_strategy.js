/**
 * Base strategy class for notification handlers.
 * All notification strategies should extend this class.
 */
import {
  getCurrentChannelId,
  isThreadPanelOpen,
} from "utils/notifications/dom_utils";

export class BaseNotificationStrategy {
  /**
   * @param {object} context - The notifications controller context
   */
  constructor(context) {
    this.context = context;
    this.application = context.application;
    this.subscription = context.subscription;
  }

  /**
   * Handles the notification. Must be implemented by subclasses.
   * @param {object} data - The notification data
   */
  handle(data) {
    throw new Error("handle() must be implemented by subclass");
  }

  /**
   * Checks if the notification should be processed for the current channel.
   * @param {object} data - The notification data
   * @returns {boolean} True if should process
   */
  shouldProcessForCurrentChannel(data) {
    if (!data.channel_id) return false;
    const currentChannelId = getCurrentChannelId(this.application);
    return (
      currentChannelId &&
      currentChannelId.toString() === data.channel_id.toString()
    );
  }

  /**
   * Checks if the user is currently viewing the channel/thread.
   * @param {object} data - The notification data
   * @param {number|null} rootMessageId - Optional root message ID for thread notifications
   * @returns {boolean} True if user is viewing the channel/thread
   */
  isViewingChannelOrThread(data, rootMessageId = null) {
    // Check if viewing the channel
    if (this.shouldProcessForCurrentChannel(data)) {
      // If it's a thread notification, also check if thread panel is open
      if (rootMessageId) {
        return isThreadPanelOpen(rootMessageId);
      }
      return true;
    }
    return false;
  }

  /**
   * Checks if the page is currently in focus.
   * @returns {boolean} True if page is visible/focused
   */
  isPageInFocus() {
    return document.visibilityState === "visible";
  }

  /**
   * Checks if browser notifications are enabled (permission granted).
   * @returns {boolean} True if notifications are enabled
   */
  areBrowserNotificationsEnabled() {
    return "Notification" in window && Notification.permission === "granted";
  }
}
