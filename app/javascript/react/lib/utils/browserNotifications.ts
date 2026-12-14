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
    url?: string;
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
  // Pause notifications: the signed-in user's
  // notifications_paused_until, kept in sync by AuthContext and the
  // notifications_paused broadcast
  private static pausedUntil: Date | null = null;

  // The notifications this page showed that are still open, for
  // notificationDismissal.ts to close once their message is read
  private static open = new Set<Notification>();

  static openNotifications(): Notification[] {
    return Array.from(this.open);
  }

  static setPausedUntil(value: string | Date | null | undefined): void {
    this.pausedUntil = value ? new Date(value) : null;
  }

  /**
   * True while notifications are paused. A pause that has run out counts
   * as none.
   */
  static isPaused(now: Date = new Date()): boolean {
    return this.pausedUntil !== null && this.pausedUntil > now;
  }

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

    if (this.isPaused()) {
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

        // Navigate to the given page (a message link) or to the
        // channel/thread if data is provided
        if (options.data) {
          const { channelId, rootMessageId, url: pageUrl } = options.data;
          if (typeof pageUrl === "string") {
            window.location.href = pageUrl;
          } else if (channelId) {
            let url = `/channels/${channelId}`;
            if (rootMessageId) {
              url += `/threads/${rootMessageId}`;
            }
            window.location.href = url;
          }
        }
      };

      // One with the same tag replaced the earlier one
      this.open.forEach((shown) => {
        if (notification.tag && shown.tag === notification.tag) this.open.delete(shown);
      });
      this.open.add(notification);
      notification.addEventListener?.("close", () => this.open.delete(notification));

      return notification;
    } catch (error) {
      console.error("Error showing notification:", error);
      return null;
    }
  }
}
