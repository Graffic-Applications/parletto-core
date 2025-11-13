import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["modal", "image", "downloadLink"];

  connect() {
    // Add click handlers to all images with attachment__preview-image class
    this.setupImageClickHandlers();

    // Listen for dynamically added images (e.g., via Turbo Streams)
    this.observer = new MutationObserver(() => {
      this.setupImageClickHandlers();
    });

    this.observer.observe(document.body, {
      childList: true,
      subtree: true,
    });

    // Also listen for Turbo events to handle page navigation
    this.turboLoadHandler = () => {
      this.setupImageClickHandlers();
    };

    this.turboFrameLoadHandler = () => {
      this.setupImageClickHandlers();
    };

    document.addEventListener("turbo:load", this.turboLoadHandler);
    document.addEventListener("turbo:frame-load", this.turboFrameLoadHandler);
  }

  disconnect() {
    if (this.observer) {
      this.observer.disconnect();
    }

    if (this.turboLoadHandler) {
      document.removeEventListener("turbo:load", this.turboLoadHandler);
    }

    if (this.turboFrameLoadHandler) {
      document.removeEventListener(
        "turbo:frame-load",
        this.turboFrameLoadHandler
      );
    }
  }

  setupImageClickHandlers() {
    // Find all images in rendered content (not in editor)
    const images = document.querySelectorAll(
      ".trix-content .attachment__preview-image:not([data-image-dialog-handled])"
    );

    images.forEach((img) => {
      // Mark as handled to avoid duplicate handlers
      img.setAttribute("data-image-dialog-handled", "true");

      // Only handle clicks on images that are not in the editor
      if (!img.closest("trix-editor")) {
        img.style.cursor = "pointer";
        img.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();

          // Try to get filename from parent figure's data attribute
          const figure = img.closest("figure.attachment");
          let filename = img.alt || "Image";

          if (figure) {
            try {
              const attachmentData = figure.getAttribute(
                "data-trix-attachment"
              );
              if (attachmentData) {
                const parsed = JSON.parse(attachmentData);
                if (parsed.filename) {
                  filename = parsed.filename;
                }
              }
            } catch (e) {
              // Fallback to alt text if parsing fails
            }
          }

          this.open(img.src, filename);
        });
      }
    });
  }

  open(imageUrl, imageFilename = "Image") {
    this.imageTarget.src = imageUrl;
    this.imageTarget.alt = imageFilename;
    this.currentImageUrl = imageUrl;

    this.modalTarget.classList.remove("hidden");
    this.modalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
  }

  download(event) {
    event.preventDefault();
    event.stopPropagation();

    if (!this.currentImageUrl) {
      return;
    }

    // Open the image in a new tab for downloading
    window.open(this.currentImageUrl, "_blank");
  }

  close() {
    this.modalTarget.classList.add("hidden");
    this.modalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
  }

  backdropClick(event) {
    if (event.target === this.modalTarget) {
      this.close();
    }
  }

  keydown(event) {
    if (
      event.key === "Escape" &&
      !this.modalTarget.classList.contains("hidden")
    ) {
      this.close();
    }
  }

  stopPropagation(event) {
    event.stopPropagation();
  }
}
