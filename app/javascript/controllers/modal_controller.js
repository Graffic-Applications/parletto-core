import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["modal", "form", "errorMessages", "errorList"];
  static values = { url: String };

  open() {
    this.modalTarget.classList.remove("hidden");
    this.modalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
    this.clearErrors();
  }

  close() {
    this.modalTarget.classList.add("hidden");
    this.modalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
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
          "X-CSRF-Token": document
            .querySelector('meta[name="csrf-token"]')
            .getAttribute("content"),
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

  // Close modal when clicking outside
  backdropClick(event) {
    if (event.target === this.modalTarget) {
      this.close();
    }
  }

  // Close modal with Escape key
  keydown(event) {
    if (
      event.key === "Escape" &&
      !this.modalTarget.classList.contains("hidden")
    ) {
      this.close();
    }
  }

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
