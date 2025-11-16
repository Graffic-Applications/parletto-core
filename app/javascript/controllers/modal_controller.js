import Dialog from "@stimulus-components/dialog";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Dialog {
  static targets = ["dialog", "form", "errorMessages", "errorList"];
  static values = { url: String };

  open() {
    super.open();
    this.clearErrors();
  }

  close() {
    super.close();
    this.clearErrors();
  }

  async submit(event) {
    event.preventDefault();

    const formData = new FormData(this.formTarget);
    const submitButton = this.formTarget.querySelector('input[type="submit"]');
    const originalText = submitButton.value;

    // Show loading state
    submitButton.value = "Creating...";
    submitButton.disabled = true;
    this.clearErrors();

    try {
      const response = await fetch(this.urlValue, {
        method: "POST",
        body: formData,
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Accept: "application/json",
          "X-CSRF-Token": getCSRFToken(),
        },
      });

      if (response.ok) {
        const data = await response.json();
        if (data.success) {
          window.location.href = data.redirect_url;
        } else {
          this.showErrors(data.errors);
        }
      } else {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
    } catch (error) {
      console.error("Error:", error);
      this.showErrors(["An unexpected error occurred. Please try again."]);
    } finally {
      // Restore button state
      submitButton.value = originalText;
      submitButton.disabled = false;
    }
  }

  // backdropClose is handled by the parent Dialog class
  // keydown is handled by the parent Dialog class

  showErrors(errors) {
    this.errorListTarget.innerHTML = "";
    errors.forEach((error) => {
      const li = document.createElement("li");
      li.textContent = error;
      this.errorListTarget.appendChild(li);
    });
    this.errorMessagesTarget.classList.remove("hidden");
  }

  clearErrors() {
    this.errorMessagesTarget.classList.add("hidden");
    this.errorListTarget.innerHTML = "";
  }
}
