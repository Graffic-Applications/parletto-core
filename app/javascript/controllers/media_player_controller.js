import { Controller } from "@hotwired/stimulus";
import Plyr from "plyr";

/**
 * Controller to initialize Plyr media players for video and audio attachments.
 * Handles both static and dynamically loaded content.
 */
export default class extends Controller {
  static values = {};

  connect() {
    // Initialize Plyr for existing media elements
    this.initializePlayers();

    // Use MutationObserver to detect new media elements added dynamically
    this.observer = new MutationObserver((mutations) => {
      let shouldReinitialize = false;
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check if the added node or its children contain media elements
            if (
              node.querySelector?.(".plyr-video, .plyr-audio") ||
              node.classList?.contains("plyr-video") ||
              node.classList?.contains("plyr-audio")
            ) {
              shouldReinitialize = true;
            }
          }
        });
      });

      if (shouldReinitialize) {
        // Small delay to ensure DOM is fully updated
        setTimeout(() => {
          this.initializePlayers();
        }, 100);
      }
    });

    // Observe the element for changes
    this.observer.observe(this.element, {
      childList: true,
      subtree: true,
    });

    // Also listen for Turbo events in case content is loaded via Turbo
    this.element.addEventListener("turbo:load", this.initializePlayers.bind(this));
    this.element.addEventListener("turbo:frame-load", this.initializePlayers.bind(this));
  }

  disconnect() {
    // Stop observing
    if (this.observer) {
      this.observer.disconnect();
    }

    // Remove Turbo event listeners
    this.element.removeEventListener("turbo:load", this.initializePlayers.bind(this));
    this.element.removeEventListener("turbo:frame-load", this.initializePlayers.bind(this));

    // Destroy all Plyr instances
    if (this.players) {
      this.players.forEach((player) => {
        if (player && typeof player.destroy === "function") {
          player.destroy();
        }
      });
      this.players = [];
    }
  }

  initializePlayers() {
    // Find all video and audio elements that don't have Plyr initialized yet
    const videoElements = this.element.querySelectorAll("video.plyr-video:not([data-plyr-initialized])");
    const audioElements = this.element.querySelectorAll("audio.plyr-audio:not([data-plyr-initialized])");

    // Initialize array to store players if it doesn't exist
    if (!this.players) {
      this.players = [];
    }

    // Initialize Plyr for videos
    videoElements.forEach((element) => {
      try {
        // Add error event listener before initializing Plyr
        element.addEventListener("error", (e) => {
          console.error("Video error:", e);
          const error = element.error;
          if (error) {
            let errorMessage = "Unable to load video.";
            switch (error.code) {
              case error.MEDIA_ERR_ABORTED:
                errorMessage = "Video playback was aborted.";
                break;
              case error.MEDIA_ERR_NETWORK:
                errorMessage = "Network error while loading video.";
                break;
              case error.MEDIA_ERR_DECODE:
                errorMessage = "Video format not supported by your browser.";
                break;
              case error.MEDIA_ERR_SRC_NOT_SUPPORTED:
                errorMessage = "Video format not supported. Try downloading the file instead.";
                break;
            }
            console.error("Video error details:", errorMessage, error);
          }
        });

        const player = new Plyr(element, {
          // Default settings - can be customized later
          controls: [
            "play-large",
            "play",
            "progress",
            "current-time",
            "mute",
            "volume",
            "settings",
            "fullscreen",
          ],
        });
        this.players.push(player);
        // Mark as initialized to avoid re-initializing
        element.setAttribute("data-plyr-initialized", "true");
      } catch (error) {
        console.error("Error initializing Plyr for video:", error);
      }
    });

    // Initialize Plyr for audio
    audioElements.forEach((element) => {
      try {
        // Add error event listener before initializing Plyr
        element.addEventListener("error", (e) => {
          console.error("Audio error:", e);
          const error = element.error;
          if (error) {
            let errorMessage = "Unable to load audio.";
            switch (error.code) {
              case error.MEDIA_ERR_ABORTED:
                errorMessage = "Audio playback was aborted.";
                break;
              case error.MEDIA_ERR_NETWORK:
                errorMessage = "Network error while loading audio.";
                break;
              case error.MEDIA_ERR_DECODE:
                errorMessage = "Audio format not supported by your browser.";
                break;
              case error.MEDIA_ERR_SRC_NOT_SUPPORTED:
                errorMessage = "Audio format not supported. Try downloading the file instead.";
                break;
            }
            console.error("Audio error details:", errorMessage, error);
          }
        });

        const player = new Plyr(element, {
          // Default settings for audio
          controls: [
            "play-large",
            "play",
            "progress",
            "current-time",
            "mute",
            "volume",
            "settings",
          ],
        });
        this.players.push(player);
        // Mark as initialized to avoid re-initializing
        element.setAttribute("data-plyr-initialized", "true");
      } catch (error) {
        console.error("Error initializing Plyr for audio:", error);
      }
    });
  }
}

