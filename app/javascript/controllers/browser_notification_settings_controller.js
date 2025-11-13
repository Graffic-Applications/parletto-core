import { Controller } from "@hotwired/stimulus";
import { BrowserNotifications } from "utils/browser_notifications";
import { getHelpLinks } from "utils/browser_detection";

/**
 * Controller for browser notification settings section.
 * Displays current permission status and allows requesting permission.
 */
export default class extends Controller {
  static targets = [
    "status",
    "statusMessage",
    "requestButton",
    "grantedMessage",
    "helpLinks",
    "browserHelpLink",
    "osHelpLink",
    "browserName",
    "osName",
  ];

  connect() {
    this.helpLinks = getHelpLinks();
    this.updateUI();
    this.updateHelpLinks();
  }

  updateUI() {
    if (!BrowserNotifications.isSupported()) {
      this.showNotSupported();
      return;
    }

    const permission = BrowserNotifications.checkPermission();

    switch (permission) {
      case "granted":
        this.showGranted();
        break;
      case "denied":
        this.showDenied();
        break;
      case "default":
        this.showDefault();
        break;
    }
  }

  showNotSupported() {
    if (this.hasStatusTarget) {
      this.statusTarget.textContent = "Not Supported";
    }
    if (this.hasStatusMessageTarget) {
      this.statusMessageTarget.textContent =
        "Your browser does not support browser notifications.";
      this.statusMessageTarget.classList.remove("hidden");
    }
    if (this.hasRequestButtonTarget) {
      this.requestButtonTarget.classList.add("hidden");
    }
    if (this.hasGrantedMessageTarget) {
      this.grantedMessageTarget.classList.add("hidden");
    }
    // Hide help links when not supported
    if (this.hasHelpLinksTarget) {
      this.helpLinksTarget.classList.add("hidden");
    }
  }

  showGranted() {
    if (this.hasStatusTarget) {
      this.statusTarget.textContent = "Enabled";
      this.statusTarget.className =
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-teal-100 text-teal-800";
    }
    if (this.hasStatusMessageTarget) {
      this.statusMessageTarget.classList.add("hidden");
    }
    if (this.hasRequestButtonTarget) {
      this.requestButtonTarget.classList.add("hidden");
    }
    if (this.hasGrantedMessageTarget) {
      this.grantedMessageTarget.classList.remove("hidden");
    }
    // Hide help links when granted
    if (this.hasHelpLinksTarget) {
      this.helpLinksTarget.classList.add("hidden");
    }
  }

  updateHelpLinks() {
    // Update browser name display
    if (this.hasBrowserNameTarget && this.helpLinks.browserName !== "Unknown") {
      this.browserNameTarget.textContent = this.helpLinks.browserName;
    }

    // Update OS name display
    if (this.hasOsNameTarget && this.helpLinks.osName !== "Unknown") {
      this.osNameTarget.textContent = this.helpLinks.osName;
    }

    // Update browser help link
    if (this.hasBrowserHelpLinkTarget && this.helpLinks.browserHelpUrl) {
      this.browserHelpLinkTarget.href = this.helpLinks.browserHelpUrl;
      this.browserHelpLinkTarget.target = "_blank";
      this.browserHelpLinkTarget.rel = "noopener noreferrer";
    } else if (this.hasBrowserHelpLinkTarget) {
      // Hide browser link if not available
      this.browserHelpLinkTarget.closest(".flex")?.classList.add("hidden");
    }

    // Update OS help link
    if (this.hasOsHelpLinkTarget && this.helpLinks.osHelpUrl) {
      this.osHelpLinkTarget.href = this.helpLinks.osHelpUrl;
      this.osHelpLinkTarget.target = "_blank";
      this.osHelpLinkTarget.rel = "noopener noreferrer";
    } else if (this.hasOsHelpLinkTarget) {
      // Hide OS link if not available
      this.osHelpLinkTarget.closest(".flex")?.classList.add("hidden");
    }
  }

  showDenied() {
    if (this.hasStatusTarget) {
      this.statusTarget.textContent = "Disabled";
      this.statusTarget.className =
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-red-100 text-red-800";
    }
    if (this.hasStatusMessageTarget) {
      this.statusMessageTarget.textContent =
        "Browser notifications are disabled. Please enable them in your browser settings to receive notifications.";
      this.statusMessageTarget.classList.remove("hidden");
    }
    if (this.hasRequestButtonTarget) {
      this.requestButtonTarget.classList.add("hidden");
    }
    if (this.hasGrantedMessageTarget) {
      this.grantedMessageTarget.classList.add("hidden");
    }
    // Show help links when denied
    if (this.hasHelpLinksTarget) {
      this.helpLinksTarget.classList.remove("hidden");
    }
  }

  showDefault() {
    if (this.hasStatusTarget) {
      this.statusTarget.textContent = "Not Enabled";
      this.statusTarget.className =
        "inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium bg-gray-100 text-gray-800";
    }
    if (this.hasStatusMessageTarget) {
      this.statusMessageTarget.textContent =
        "Enable browser notifications to get notified about new messages, mentions, and direct messages.";
      this.statusMessageTarget.classList.remove("hidden");
    }
    if (this.hasRequestButtonTarget) {
      this.requestButtonTarget.classList.remove("hidden");
    }
    if (this.hasGrantedMessageTarget) {
      this.grantedMessageTarget.classList.add("hidden");
    }
    // Hide help links for default state (user can request permission)
    if (this.hasHelpLinksTarget) {
      this.helpLinksTarget.classList.add("hidden");
    }
  }

  async requestPermission() {
    // Request permission (user gesture required)
    const permission = await BrowserNotifications.requestPermission();

    // Update UI based on result
    this.updateUI();
  }
}
