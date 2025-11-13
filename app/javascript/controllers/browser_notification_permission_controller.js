import { Controller } from "@hotwired/stimulus";
import { BrowserNotifications } from "utils/browser_notifications";

/**
 * Controller for handling browser notification permission request modal.
 * Shows modal on first organization entry with three options:
 * - Enable: Request permission
 * - Remind me later: Dismiss for 24 hours
 * - Never ask again: Permanently dismiss
 */
export default class extends Controller {
  static targets = ["modal"];

  connect() {
    this.checkAndShowModal();
  }

  checkAndShowModal() {
    // Check if browser supports notifications
    if (!BrowserNotifications.isSupported()) {
      return;
    }

    // Check permission status
    const permission = BrowserNotifications.checkPermission();
    if (permission !== "default") {
      // Permission already granted or denied, don't show modal
      return;
    }

    // Check localStorage for "never ask again"
    const neverAsk = localStorage.getItem("browser_notifications_never_ask");
    if (neverAsk === "true") {
      return;
    }

    // Check localStorage for "remind later" timestamp
    const remindLaterTimestamp = localStorage.getItem(
      "browser_notifications_remind_later"
    );
    if (remindLaterTimestamp) {
      const timestamp = parseInt(remindLaterTimestamp, 10);
      const now = Date.now();
      const twentyFourHours = 24 * 60 * 60 * 1000; // 24 hours in milliseconds

      // If less than 24 hours have passed, don't show modal
      if (now - timestamp < twentyFourHours) {
        return;
      }

      // 24+ hours have passed, clear the timestamp and show modal
      localStorage.removeItem("browser_notifications_remind_later");
    }

    // Show the modal
    this.showModal();
  }

  showModal() {
    if (this.hasModalTarget) {
      this.modalTarget.classList.remove("hidden");
    }
  }

  hideModal() {
    if (this.hasModalTarget) {
      this.modalTarget.classList.add("hidden");
    }
  }

  async enable() {
    // Request permission (user gesture required)
    const permission = await BrowserNotifications.requestPermission();

    // Hide modal regardless of result
    this.hideModal();

    // If permission was granted, we're done
    // If denied, user can enable later in settings
  }

  remindLater() {
    // Store current timestamp
    localStorage.setItem(
      "browser_notifications_remind_later",
      Date.now().toString()
    );
    this.hideModal();
  }

  neverAskAgain() {
    // Store flag to never ask again
    localStorage.setItem("browser_notifications_never_ask", "true");
    this.hideModal();
  }
}
