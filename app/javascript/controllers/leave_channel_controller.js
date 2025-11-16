import Dialog from "@stimulus-components/dialog";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Dialog {
  static targets = ["dialog", "confirmButton"];
  static values = { url: String };

  openModal(event) {
    if (event) event.preventDefault();
    super.open();
  }

  closeModal(event) {
    if (event) event.preventDefault();
    super.close();
  }

  // backdropClose is handled by the parent Dialog class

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

  // keydown is handled by the parent Dialog class
}

