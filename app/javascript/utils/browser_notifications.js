/**
 * Browser notification utility service.
 * Handles browser notification API interactions.
 */
export class BrowserNotifications {
  /**
   * Check if browser supports notifications
   * @returns {boolean} True if notifications are supported
   */
  static isSupported() {
    return "Notification" in window;
  }

  /**
   * Check current permission status
   * @returns {string} "default", "granted", or "denied"
   */
  static checkPermission() {
    if (!this.isSupported()) {
      return "denied";
    }
    return Notification.permission;
  }

  /**
   * Request permission from user (must be called on user gesture)
   * @returns {Promise<string>} Promise that resolves to permission status
   */
  static async requestPermission() {
    if (!this.isSupported()) {
      return Promise.resolve("denied");
    }

    if (Notification.permission === "granted") {
      return Promise.resolve("granted");
    }

    if (Notification.permission === "denied") {
      return Promise.resolve("denied");
    }

    try {
      const permission = await Notification.requestPermission();
      return permission;
    } catch (error) {
      console.error("Error requesting notification permission:", error);
      return "denied";
    }
  }

  /**
   * Show a browser notification
   * @param {string} title - Notification title
   * @param {object} options - Notification options (body, icon, tag, data, etc.)
   * @returns {Notification|null} The notification object or null if not shown
   */
  static showNotification(title, options = {}) {
    if (!this.isSupported()) {
      return null;
    }

    if (Notification.permission !== "granted") {
      return null;
    }

    try {
      const notification = new Notification(title, {
        body: options.body || "",
        icon: options.icon || "/icon.png",
        tag: options.tag || undefined,
        data: options.data || {},
        badge: options.badge || "/icon.png",
        ...options,
      });

      // Handle notification click
      notification.onclick = (event) => {
        event.preventDefault();
        notification.close();

        // Focus the window
        window.focus();

        // Navigate to the channel/thread if data is provided
        if (options.data) {
          const { channelId, rootMessageId } = options.data;
          if (channelId) {
            let url = `/channels/${channelId}`;
            if (rootMessageId) {
              url += `/threads/${rootMessageId}`;
            }
            // Use Turbo to navigate
            if (window.Turbo) {
              window.Turbo.visit(url);
            } else {
              window.location.href = url;
            }
          }
        }
      };

      return notification;
    } catch (error) {
      console.error("Error showing notification:", error);
      return null;
    }
  }
}
