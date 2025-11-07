import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["modal", "confirmButton"];
  static values = { url: String };

  openModal(event) {
    if (event) event.preventDefault();
    this.modalTarget.classList.remove("hidden");
    this.modalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
  }

  closeModal(event) {
    if (event) event.preventDefault();
    this.modalTarget.classList.add("hidden");
    this.modalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
  }

  backdropClick(event) {
    if (event.target === this.modalTarget) {
      this.closeModal();
    }
  }

  async confirmLeave(event) {
    if (event) event.preventDefault();

    const originalText = this.confirmButtonTarget.textContent;
    this.confirmButtonTarget.textContent = "Leaving...";
    this.confirmButtonTarget.disabled = true;

    try {
      const response = await fetch(this.urlValue, {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
        credentials: "same-origin",
      });

      if (response.ok) {
        const data = await response.json();
        // Force a full page reload to ensure sidebar updates
        window.location.replace("/channels");
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage = errorData.errors?.[0] || "Failed to leave channel";
        alert(errorMessage);
        this.confirmButtonTarget.textContent = originalText;
        this.confirmButtonTarget.disabled = false;
      }
    } catch (error) {
      console.error("Error leaving channel:", error);
      alert("An unexpected error occurred. Please try again.");
      this.confirmButtonTarget.textContent = originalText;
      this.confirmButtonTarget.disabled = false;
    }
  }

  // Close modal with Escape key
  keydown(event) {
    if (
      event.key === "Escape" &&
      !this.modalTarget.classList.contains("hidden")
    ) {
      this.closeModal();
    }
  }
}

