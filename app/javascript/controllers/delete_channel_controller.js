import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = [
    "choiceModal",
    "deleteModal",
    "deleteButton",
    "nameInput",
    "archiveButton",
  ];
  static values = {
    url: String,
    archiveUrl: String,
    name: String,
  };

  openModal(event) {
    if (event) event.preventDefault();
    this.choiceModalTarget.classList.remove("hidden");
    this.choiceModalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
  }

  closeChoiceModal(event) {
    if (event) event.preventDefault();
    this.choiceModalTarget.classList.add("hidden");
    this.choiceModalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
  }

  openDeleteModal(event) {
    if (event) event.preventDefault();
    // Close choice modal and open delete modal
    this.closeChoiceModal();
    this.deleteModalTarget.classList.remove("hidden");
    this.deleteModalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
    // Reset the name input
    if (this.hasNameInputTarget) {
      this.nameInputTarget.value = "";
      this.nameInputTarget.focus();
    }
    if (this.hasDeleteButtonTarget) {
      this.deleteButtonTarget.disabled = true;
    }
  }

  backToChoice(event) {
    if (event) event.preventDefault();
    // Close delete modal and open choice modal
    this.closeDeleteModal();
    this.choiceModalTarget.classList.remove("hidden");
    this.choiceModalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
  }

  closeDeleteModal(event) {
    if (event) event.preventDefault();
    this.deleteModalTarget.classList.add("hidden");
    this.deleteModalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
    // Reset the name input
    if (this.hasNameInputTarget) {
      this.nameInputTarget.value = "";
    }
    if (this.hasDeleteButtonTarget) {
      this.deleteButtonTarget.disabled = true;
    }
  }

  backdropClickChoice(event) {
    if (event.target === this.choiceModalTarget) {
      this.closeChoiceModal();
    }
  }

  backdropClickDelete(event) {
    if (event.target === this.deleteModalTarget) {
      this.closeDeleteModal();
    }
  }

  keydownChoice(event) {
    if (
      event.key === "Escape" &&
      !this.choiceModalTarget.classList.contains("hidden")
    ) {
      this.closeChoiceModal();
    }
  }

  keydownDelete(event) {
    if (
      event.key === "Escape" &&
      !this.deleteModalTarget.classList.contains("hidden")
    ) {
      this.closeDeleteModal();
    }
  }

  checkNameMatch(event) {
    const inputValue = event.target.value.trim();
    const channelName = this.nameValue;
    const matches = inputValue === channelName;

    if (this.hasDeleteButtonTarget) {
      this.deleteButtonTarget.disabled = !matches;
    }
  }

  async archive(event) {
    if (event) event.preventDefault();

    const originalText = this.archiveButtonTarget.textContent;
    this.archiveButtonTarget.textContent = "Archiving...";
    this.archiveButtonTarget.disabled = true;

    try {
      const response = await fetch(this.archiveUrlValue, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": getCSRFToken(),
          Accept: "application/json",
        },
        credentials: "same-origin",
      });

      if (response.ok) {
        const data = await response.json();
        // Close the modal before redirecting
        this.closeChoiceModal();
        // Force a full page reload to ensure sidebar updates
        window.location.replace("/channels");
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage =
          errorData.errors?.[0] || "Failed to archive channel";
        alert(errorMessage);
        this.archiveButtonTarget.textContent = originalText;
        this.archiveButtonTarget.disabled = false;
      }
    } catch (error) {
      console.error("Error archiving channel:", error);
      alert("An unexpected error occurred. Please try again.");
      this.archiveButtonTarget.textContent = originalText;
      this.archiveButtonTarget.disabled = false;
    }
  }

  async confirmDelete(event) {
    if (event) event.preventDefault();

    // Check if name matches
    const inputValue = this.hasNameInputTarget
      ? this.nameInputTarget.value.trim()
      : "";
    const channelName = this.nameValue;

    if (inputValue !== channelName) {
      // Name doesn't match, don't proceed
      return;
    }

    // Name matches, proceed with deletion
    const originalText = this.deleteButtonTarget.textContent;
    this.deleteButtonTarget.textContent = "Deleting...";
    this.deleteButtonTarget.disabled = true;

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
        // Close the modal before redirecting
        this.closeDeleteModal();
        // Force a full page reload to ensure sidebar updates
        window.location.replace("/channels");
      } else {
        const errorData = await response.json().catch(() => ({}));
        const errorMessage =
          errorData.errors?.[0] || "Failed to delete channel";
        alert(errorMessage);
        this.deleteButtonTarget.textContent = originalText;
        this.deleteButtonTarget.disabled = false;
      }
    } catch (error) {
      console.error("Error deleting channel:", error);
      alert("An unexpected error occurred. Please try again.");
      this.deleteButtonTarget.textContent = originalText;
      this.deleteButtonTarget.disabled = false;
    }
  }
}
