/**
 * Browser notification utility service.
 * Handles browser notification API interactions.
 */

export type NotificationPermission = "default" | "granted" | "denied";

export interface NotificationOptions {
  body?: string;
  icon?: string;
  tag?: string;
  data?: {
    channelId?: number;
    rootMessageId?: number;
    [key: string]: unknown;
  };
  badge?: string;
  [key: string]: unknown;
}

/**
 * Browser notification utility service.
 * Handles browser notification API interactions.
 */
export class BrowserNotifications {
  /**
   * Check if browser supports notifications
   * @returns True if notifications are supported
   */
  static isSupported(): boolean {
    return "Notification" in window;
  }

  /**
   * Check current permission status
   * @returns "default", "granted", or "denied"
   */
  static checkPermission(): NotificationPermission {
    if (!this.isSupported()) {
      return "denied";
    }
    return Notification.permission as NotificationPermission;
  }

  /**
   * Request permission from user (must be called on user gesture)
   * @returns Promise that resolves to permission status
   */
  static async requestPermission(): Promise<NotificationPermission> {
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
      return permission as NotificationPermission;
    } catch (error) {
      console.error("Error requesting notification permission:", error);
      return "denied";
    }
  }

  /**
   * Show a browser notification
   * @param title - Notification title
   * @param options - Notification options (body, icon, tag, data, etc.)
   * @returns The notification object or null if not shown
   */
  static showNotification(
    title: string,
    options: NotificationOptions = {}
  ): Notification | null {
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
            // Use Turbo to navigate (if present)
            const turbo = (
              window as unknown as { Turbo?: { visit?: (url: string) => void } }
            ).Turbo;
            if (turbo?.visit) {
              turbo.visit(url);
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
