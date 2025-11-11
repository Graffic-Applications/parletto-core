import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";
import { showToast } from "utils/toast";

export default class extends Controller {
  static values = {
    organizationId: String,
    uploadUrl: String,
    deleteUrl: String,
    maxFileSize: { type: Number, default: 5 * 1024 * 1024 }, // 5MB in bytes
    maxFileSizeMB: { type: Number, default: 5 }, // 5MB for display
  };

  static targets = ["editor", "toolbar"];

  // Map to store controller instances by element for document-level event handling
  static controllerMap = new WeakMap();

  // Class-level flag to ensure document listener is only added once
  static actionTextPrevented = false;

  connect() {
    // Store this controller instance in the map
    this.constructor.controllerMap.set(this.element, this);

    this.setupProgressPopup();
    this.setupAttachmentHandlers();
    this.preventActionTextDirectUploads();
  }

  preventActionTextDirectUploads() {
    // Prevent ActionText from using direct uploads for our controller instances
    // ActionText tries to upload directly to R2 which causes CORS errors
    // We handle uploads ourselves via our custom endpoint

    // ActionText listens at the document level, so we need to intercept there too
    // Use a class-level flag to ensure we only add the listener once
    if (this.constructor.actionTextPrevented) return;
    this.constructor.actionTextPrevented = true;

    // Listen at document level in capture phase to intercept before ActionText
    document.addEventListener(
      "trix-attachment-add",
      (e) => {
        // Check if this attachment is in one of our controllers
        const editor = e.target;
        if (!editor || editor.tagName !== "TRIX-EDITOR") return;

        const controllerElement = editor.closest(
          "[data-controller*='trix-file-upload']"
        );
        if (!controllerElement) return; // Not our controller, let ActionText handle it

        const attachment = e.attachment;
        // If this is a file attachment that needs uploading, handle it ourselves
        // This prevents ActionText from trying to use direct uploads
        if (attachment.file && !attachment.getAttributes().url) {
          // Stop propagation to prevent ActionText from handling it
          e.stopImmediatePropagation();

          // Find the controller instance from our map
          const controller =
            this.constructor.controllerMap.get(controllerElement);
          if (controller) {
            controller.uploadAttachment(attachment);
          }
        }
      },
      true // Capture phase - runs before ActionText's handlers
    );
  }

  setupAttachmentHandlers() {
    const editor = this.getEditor();
    if (!editor) {
      // Retry if editor isn't ready yet
      setTimeout(() => this.setupAttachmentHandlers(), 50);
      return;
    }

    // Note: trix-attachment-add is handled in preventActionTextDirectUploads
    // to ensure we intercept before ActionText

    // NOTE: We do NOT listen to trix-attachment-remove here because it fires
    // when ActionText processes attachments during form submission, which would
    // incorrectly delete files. We only delete files when the user explicitly
    // removes an attachment via removeAttachment() method.

    // Add delete buttons to attachments after they're inserted
    editor.addEventListener("trix-change", () => {
      this.addDeleteButtonsToAttachments();
    });

    // Handle click on attachments to open files
    editor.addEventListener("click", (e) => {
      const attachment = e.target.closest("figure[data-trix-attachment]");
      if (!attachment) return;

      // Handle delete button click
      if (
        e.target.closest(".attachment-delete") ||
        e.target.classList.contains("attachment-delete")
      ) {
        e.preventDefault();
        e.stopPropagation();
        this.removeAttachment(attachment);
        return false;
      }

      // Handle attachment clicks to open files
      const link = attachment.querySelector("a[href]");
      if (link && link.href) {
        e.preventDefault();
        window.open(link.href, "_blank");
      }
    });
  }

  async uploadAttachment(attachment) {
    const file = attachment.file;
    if (!file) return;

    // Validate file size before upload
    const maxSize = this.maxFileSizeValue;
    if (file.size > maxSize) {
      const maxSizeMB = this.maxFileSizeMBValue;
      const fileSizeMB = (file.size / (1024 * 1024)).toFixed(2);
      const errorMessage = `File size (${fileSizeMB}MB) exceeds the maximum allowed size of ${maxSizeMB}MB`;

      // Remove the attachment
      attachment.remove();

      // Show error toast
      showToast(errorMessage, "error");

      return Promise.reject(new Error(errorMessage));
    }

    // Show progress
    this.showProgress(0);

    const formData = new FormData();
    formData.append("file", file);

    const xhr = new XMLHttpRequest();

    return new Promise((resolve, reject) => {
      xhr.upload.addEventListener("progress", (e) => {
        if (e.lengthComputable) {
          const percentComplete = (e.loaded / e.total) * 100;
          this.showProgress(percentComplete);
        }
      });

      xhr.addEventListener("load", () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          try {
            const response = JSON.parse(xhr.responseText);
            if (response.success) {
              // Update attachment with the uploaded file URL, blob ID, and sgid
              // ActionText requires sgid (signed global ID) to properly reference the blob
              const attributes = {
                url: response.url,
                href: response.url,
                "data-trix-blob-id": response.blob_id,
              };

              // Add sgid if provided (required for ActionText)
              if (response.sgid) {
                attributes.sgid = response.sgid;
              }

              attachment.setAttributes(attributes);

              // Set upload progress to 100%
              if (attachment.setUploadProgress) {
                attachment.setUploadProgress(100);
              }

              this.hideProgress();
              resolve(response);
            } else {
              const errorMessage = response.errors
                ? Array.isArray(response.errors)
                  ? response.errors.join(", ")
                  : response.errors
                : response.error || "Upload failed";

              attachment.remove();
              this.hideProgress();
              showToast(errorMessage, "error");
              reject(new Error(errorMessage));
            }
          } catch (e) {
            const errorMessage = "Failed to parse response";
            attachment.remove();
            this.hideProgress();
            showToast(errorMessage, "error");
            reject(new Error(errorMessage));
          }
        } else {
          try {
            const error = JSON.parse(xhr.responseText);
            const errorMessage = error.errors
              ? Array.isArray(error.errors)
                ? error.errors.join(", ")
                : error.errors
              : error.error || "Upload failed";

            attachment.remove();
            this.hideProgress();
            showToast(errorMessage, "error");
            reject(new Error(errorMessage));
          } catch (e) {
            const errorMessage = `Upload failed with status ${xhr.status}`;
            attachment.remove();
            this.hideProgress();
            showToast(errorMessage, "error");
            reject(new Error(errorMessage));
          }
        }
      });

      xhr.addEventListener("error", () => {
        const errorMessage = "Network error during upload";
        attachment.remove();
        this.hideProgress();
        showToast(errorMessage, "error");
        reject(new Error(errorMessage));
      });

      xhr.open("POST", this.uploadUrlValue);
      xhr.setRequestHeader("X-CSRF-Token", getCSRFToken());
      xhr.send(formData);
    });
  }

  addDeleteButtonsToAttachments() {
    const editor = this.getEditor();
    if (!editor) return;

    const attachments = editor.querySelectorAll("figure[data-trix-attachment]");
    attachments.forEach((figure) => {
      const figcaption = figure.querySelector("figcaption.attachment__caption");
      if (figcaption && !figcaption.querySelector(".attachment-delete")) {
        const deleteButton = document.createElement("button");
        deleteButton.type = "button";
        deleteButton.className = "attachment-delete";
        deleteButton.setAttribute("aria-label", "Remove attachment");
        deleteButton.innerHTML = `
          <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M18 6 6 18"/>
            <path d="m6 6 12 12"/>
          </svg>
        `;

        deleteButton.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.removeAttachment(figure);
        });

        figcaption.appendChild(deleteButton);
      }
    });
  }

  removeAttachment(attachmentElement) {
    const blobId = this.extractBlobIdFromElement(attachmentElement);

    // Remove the element - Trix will handle the rest via trix-change event
    attachmentElement.remove();

    // Trigger Trix change to update content
    const editor = this.getEditor();
    if (editor && editor.editor) {
      // Dispatch trix-change event so Trix knows the content changed
      setTimeout(() => {
        editor.dispatchEvent(new Event("trix-change", { bubbles: true }));
      }, 10);
    }

    // Delete file from server
    if (blobId) {
      this.deleteAttachment(blobId);
    }
  }

  extractBlobId(attachment) {
    if (!attachment) return null;
    const attrs = attachment.getAttributes();
    return attrs["data-trix-blob-id"] || attrs.sgid || null;
  }

  extractBlobIdFromElement(element) {
    if (!element) return null;

    // Try direct attribute first
    const directId = element.getAttribute("data-trix-blob-id");
    if (directId) return directId;

    // Try parsing data-trix-attachment JSON
    const attachmentData = element.getAttribute("data-trix-attachment");
    if (attachmentData) {
      try {
        const parsed = JSON.parse(attachmentData);
        return parsed["data-trix-blob-id"] || parsed.sgid || null;
      } catch (e) {
        // Ignore parse errors
      }
    }

    return null;
  }

  async deleteAttachment(blobId) {
    if (!blobId) return;

    try {
      const url = this.deleteUrlValue.replace(/__BLOB_ID__/g, blobId);
      const response = await fetch(url, {
        method: "DELETE",
        headers: {
          "X-CSRF-Token": getCSRFToken(),
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        console.error("Failed to delete attachment:", blobId);
      }
    } catch (error) {
      console.error("Error deleting attachment:", error);
    }
  }

  setupProgressPopup() {
    const popup = document.createElement("div");
    popup.id = "trix-upload-progress";
    popup.className =
      "hidden absolute bg-white border border-gray-200 rounded-lg shadow-lg p-4 z-[10000] min-w-[300px]";
    popup.innerHTML = `
      <div class="flex items-center gap-3 mb-3">
        <div class="animate-spin rounded-full h-4 w-4 border-2 border-teal-600 border-t-transparent"></div>
        <span class="text-sm font-medium text-gray-700">Processing...</span>
      </div>
      <div class="w-full bg-gray-200 rounded-full h-2">
        <div class="bg-teal-600 h-2 rounded-full transition-all duration-300" style="width: 0%"></div>
      </div>
    `;
    this.progressPopup = popup;
    document.body.appendChild(popup);
  }

  showProgress(percent) {
    const popup = this.progressPopup;
    if (!popup) return;

    const progressBar = popup.querySelector("div > div");
    if (progressBar) {
      progressBar.style.width = `${Math.min(100, Math.max(0, percent))}%`;
    }

    // Position popup above toolbar
    this.findToolbar().then((toolbar) => {
      if (toolbar) {
        const rect = toolbar.getBoundingClientRect();
        popup.style.position = "fixed";
        popup.style.bottom = `${window.innerHeight - rect.top + 8}px`;
        popup.style.left = `${rect.left}px`;
        popup.classList.remove("hidden");
      }
    });
  }

  hideProgress() {
    if (this.progressPopup) {
      this.progressPopup.classList.add("hidden");
      const progressBar = this.progressPopup.querySelector("div > div");
      if (progressBar) {
        progressBar.style.width = "0%";
      }
    }
  }

  async findToolbar() {
    const editor = this.getEditor();
    if (!editor) return null;

    // Try to find toolbar
    let toolbar = editor.previousElementSibling;
    if (toolbar && toolbar.tagName === "TRIX-TOOLBAR") {
      return toolbar;
    }

    // Try parent
    toolbar = editor.parentElement?.querySelector("trix-toolbar");
    if (toolbar) {
      return toolbar;
    }

    // Wait for it to be created
    return new Promise((resolve) => {
      const checkToolbar = () => {
        const found = editor.parentElement?.querySelector("trix-toolbar");
        if (found) {
          resolve(found);
        } else {
          setTimeout(checkToolbar, 50);
        }
      };
      checkToolbar();
    });
  }

  getEditor() {
    if (this.hasEditorTarget) {
      return this.editorTarget;
    }
    return this.element.querySelector("trix-editor");
  }

  disconnect() {
    // Clean up controller from map
    this.constructor.controllerMap.delete(this.element);

    if (this.progressPopup) {
      this.progressPopup.remove();
    }
  }
}
