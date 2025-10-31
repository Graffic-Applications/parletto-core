import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static values = {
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
      formData.append("photo", file);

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
        throw new Error(errorData.error || "Failed to upload photo");
      }

      const { photo_url } = await uploadResponse.json();

      // Update preview with new URL
      if (photo_url) {
        const photoImage = document.getElementById("photo-image");
        const photoInitials = document.getElementById("photo-initials");

        if (photoImage) {
          photoImage.src = photo_url;
          photoImage.classList.remove("hidden");
        } else {
          const preview = document.getElementById("photo-preview");
          preview.innerHTML = `<img src="${photo_url}" alt="Profile photo" class="w-full h-full object-cover rounded-full" id="photo-image">`;
        }

        if (photoInitials) {
          photoInitials.classList.add("hidden");
        }

        // Update all sidebar avatars with the new photo URL
        this.updateSidebarAvatars(photo_url);
      }

      // Hide progress
      setTimeout(() => {
        progressContainer.classList.add("hidden");
        progressBar.style.width = "0%";
      }, 1000);
    } catch (error) {
      console.error("Upload error:", error);
      this.showError(
        error.message || "Failed to upload photo. Please try again."
      );
      progressContainer.classList.add("hidden");
      progressBar.style.width = "0%";
    }
  }

  showPreview(file) {
    const reader = new FileReader();
    reader.onload = (e) => {
      const preview = document.getElementById("photo-preview");
      const photoImage = document.getElementById("photo-image");
      const photoInitials = document.getElementById("photo-initials");

      if (photoImage) {
        photoImage.src = e.target.result;
      } else {
        if (photoInitials) {
          photoInitials.classList.add("hidden");
        }
        preview.innerHTML = `<img src="${e.target.result}" alt="Profile photo preview" class="w-full h-full object-cover rounded-full" id="photo-image">`;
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

  updateSidebarAvatars(photoUrl) {
    // Find all user avatar containers
    const avatarContainers = document.querySelectorAll(
      '[data-user-avatar="true"]'
    );

    avatarContainers.forEach((container) => {
      // Check if avatar already has an image
      let avatarImage = container.querySelector(
        '[data-user-avatar-image="true"]'
      );
      const avatarInitials = container.querySelector(
        '[data-user-avatar-initials="true"]'
      );

      if (avatarImage) {
        // Update existing image src
        avatarImage.src = photoUrl;
      } else {
        // Create new image element and replace initials
        if (avatarInitials) {
          avatarInitials.remove();
        }
        avatarImage = document.createElement("img");
        avatarImage.src = photoUrl;
        avatarImage.alt = "User avatar";
        avatarImage.className = "w-full h-full object-cover";
        avatarImage.setAttribute("data-user-avatar-image", "true");
        container.appendChild(avatarImage);
      }
    });
  }
}
