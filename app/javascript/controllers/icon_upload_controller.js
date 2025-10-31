import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static values = {
    organizationId: String,
    uploadUrlPath: String,
  };

  async handleFileSelect(event) {
    const file = event.target.files[0];
    if (!file) return;

    // Validate file
    if (!file.type.startsWith("image/")) {
      this.showError("Please select an image file.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      this.showError("File size must be less than 5MB.");
      return;
    }

    // Show preview
    this.showPreview(file);

    // Hide error
    this.hideError();

    // Show progress
    const progressContainer = document.getElementById("upload-progress");
    const progressBar = progressContainer.querySelector("div > div");
    progressContainer.classList.remove("hidden");
    progressBar.style.width = "0%";

    try {
      // Create FormData for multipart upload
      const formData = new FormData();
      formData.append("icon", file);

      // Upload file directly to Rails backend
      progressBar.style.width = "50%";

      const uploadResponse = await fetch(this.uploadUrlPathValue, {
        method: "POST",
        headers: {
          "X-CSRF-Token": this.getCSRFToken(),
        },
        body: formData,
      });

      progressBar.style.width = "100%";

      if (!uploadResponse.ok) {
        const errorData = await uploadResponse.json();
        throw new Error(errorData.error || "Failed to upload icon");
      }

      const { icon_url } = await uploadResponse.json();

      // Update preview with new URL
      if (icon_url) {
        const iconImage = document.getElementById("icon-image");
        const iconInitials = document.getElementById("icon-initials");

        if (iconImage) {
          iconImage.src = icon_url;
          iconImage.classList.remove("hidden");
        } else {
          const preview = document.getElementById("icon-preview");
          preview.innerHTML = `<img src="${icon_url}" alt="Organization icon" class="w-full h-full object-cover" id="icon-image">`;
        }

        if (iconInitials) {
          iconInitials.classList.add("hidden");
        }
      }

      // Hide progress
      setTimeout(() => {
        progressContainer.classList.add("hidden");
        progressBar.style.width = "0%";
      }, 1000);
    } catch (error) {
      console.error("Upload error:", error);
      this.showError(
        error.message || "Failed to upload icon. Please try again."
      );
      progressContainer.classList.add("hidden");
      progressBar.style.width = "0%";
    }
  }

  showPreview(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const preview = document.getElementById("icon-preview");
      const iconImage = document.getElementById("icon-image");
      const iconInitials = document.getElementById("icon-initials");

      if (iconImage) {
        iconImage.src = e.target.result;
      } else {
        if (iconInitials) {
          iconInitials.classList.add("hidden");
        }
        preview.innerHTML = `<img src="${e.target.result}" alt="Organization icon preview" class="w-full h-full object-cover" id="icon-image">`;
      }
    };
    reader.readAsDataURL(file);
  }

  showError(message) {
    const errorElement = document.getElementById("upload-error");
    if (errorElement) {
      errorElement.textContent = message;
      errorElement.classList.remove("hidden");
    }
  }

  hideError() {
    const errorElement = document.getElementById("upload-error");
    if (errorElement) {
      errorElement.classList.add("hidden");
    }
  }

  getCSRFToken() {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token ? token.getAttribute("content") : "";
  }
}
