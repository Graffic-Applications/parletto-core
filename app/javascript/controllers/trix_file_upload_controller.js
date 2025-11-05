import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static values = {
    organizationId: String,
    uploadUrl: String,
    deleteUrl: String,
  };

  static targets = ["editor", "toolbar"];

  connect() {
    console.log("TrixFileUploadController connected");
    this.previousBlobIds = [];
    this.setupAttachButton();
    this.setupFileInput();
    this.setupProgressPopup();
    this.setupAttachmentDeletion();
    this.preventTrixDirectUploads();
    console.log("TrixFileUploadController setup complete");
  }

  preventTrixDirectUploads() {
    // Prevent ActionText/Trix from using direct uploads globally
    // This prevents CORS issues when uploading to R2
    document.addEventListener(
      "trix-file-accept",
      (e) => {
        // Only prevent if this is our custom upload controller
        if (e.target?.closest("[data-controller*='trix-file-upload']")) {
          e.preventDefault();
          e.stopPropagation();
          return false;
        }
      },
      true
    );
  }

  setupAttachButton() {
    // Wait for toolbar to be ready
    this.findToolbar().then((toolbar) => {
      const attachButton = toolbar.querySelector(".trix-button--icon-attach");
      if (attachButton) {
        // Completely replace the button's behavior
        // Remove all existing event listeners by cloning
        const newButton = attachButton.cloneNode(true);
        attachButton.parentNode.replaceChild(newButton, attachButton);

        // Add our handler with highest priority (capture phase)
        newButton.addEventListener(
          "click",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            this.handleAttachClick();
            return false;
          },
          true
        );

        // Prevent trix-action-invoke
        newButton.addEventListener(
          "trix-action-invoke",
          (e) => {
            e.preventDefault();
            e.stopPropagation();
            e.stopImmediatePropagation();
            this.handleAttachClick();
            return false;
          },
          true
        );

        // Also prevent Trix from handling mousedown
        newButton.addEventListener(
          "mousedown",
          (e) => {
            e.stopPropagation();
            e.stopImmediatePropagation();
          },
          true
        );
      }

      // Use MutationObserver to detect when Trix creates file inputs
      this.setupFileInputInterceptor(toolbar);
    });
  }

  setupFileInputInterceptor(toolbar) {
    // Watch for file inputs that Trix might create
    const observer = new MutationObserver((mutations) => {
      mutations.forEach((mutation) => {
        mutation.addedNodes.forEach((node) => {
          if (node.nodeType === Node.ELEMENT_NODE) {
            // Check if it's a file input
            if (node.tagName === "INPUT" && node.type === "file") {
              // Check if it's NOT our file input
              if (!node.hasAttribute("data-trix-file-input")) {
                // This is likely Trix's file input - intercept it
                this.interceptTrixFileInput(node);
              }
            }
            // Check children too
            const fileInputs = node.querySelectorAll?.('input[type="file"]');
            if (fileInputs) {
              fileInputs.forEach((input) => {
                if (!input.hasAttribute("data-trix-file-input")) {
                  this.interceptTrixFileInput(input);
                }
              });
            }
          }
        });
      });
    });

    // Observe the toolbar and document body for new file inputs
    observer.observe(toolbar, { childList: true, subtree: true });
    observer.observe(document.body, { childList: true, subtree: true });

    // Also check for existing file inputs
    document.querySelectorAll('input[type="file"]').forEach((input) => {
      if (!input.hasAttribute("data-trix-file-input")) {
        // Check if it's inside a trix-toolbar or trix-editor
        if (input.closest("trix-toolbar") || input.closest("trix-editor")) {
          this.interceptTrixFileInput(input);
        }
      }
    });

    this.fileInputObserver = observer;
  }

  interceptTrixFileInput(input) {
    // Mark this input as intercepted to avoid double handling
    if (input.hasAttribute("data-trix-file-intercepted")) {
      return;
    }
    input.setAttribute("data-trix-file-intercepted", "true");

    // Prevent Trix's file input from working - just block it
    input.addEventListener(
      "change",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        // Reset Trix's input
        input.value = "";
        return false;
      },
      true
    );

    // Prevent click events on Trix's input - just block it
    // Our attach button handler already triggers our file input
    input.addEventListener(
      "click",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      },
      true
    );

    // Also prevent mousedown
    input.addEventListener(
      "mousedown",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        return false;
      },
      true
    );
  }

  setupFileInput() {
    // Create hidden file input
    const fileInput = document.createElement("input");
    fileInput.type = "file";
    fileInput.style.display = "none";
    fileInput.setAttribute("data-trix-file-input", "true"); // Mark it so we can identify it

    // Use capture phase to intercept before Trix
    fileInput.addEventListener(
      "change",
      (e) => {
        console.log("File input change event fired");
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.handleFileSelect(e);
      },
      true
    ); // Capture phase - fires before bubble phase

    // Also prevent Trix from seeing this input
    fileInput.addEventListener(
      "trix-file-accept",
      (e) => {
        console.log("Preventing trix-file-accept");
        e.preventDefault();
        e.stopPropagation();
        return false;
      },
      true
    );

    this.fileInput = fileInput;
    document.body.appendChild(fileInput);
    console.log("File input created and attached");
  }

  setupProgressPopup() {
    // Create progress popup element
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

  setupAttachmentDeletion() {
    // Wait for editor to be ready
    const setupListeners = () => {
      const editor = this.getEditor();
      if (!editor) {
        setTimeout(setupListeners, 50);
        return;
      }

      // Prevent Trix from handling file attachments via its default system
      // This prevents it from trying to use direct uploads to R2
      editor.addEventListener(
        "trix-file-accept",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          return false;
        },
        true
      );

      // Listen for trix-change events to detect attachment removal
      // BUT prevent it from running immediately after our insertions
      let isInsertingAttachment = false;
      this.isInsertingAttachment = () => isInsertingAttachment;
      this.setInsertingAttachment = (value) => {
        isInsertingAttachment = value;
      };

      editor.addEventListener("trix-change", (e) => {
        // Skip handling if we're in the middle of inserting an attachment
        if (isInsertingAttachment) {
          return;
        }
        this.handleTrixChange(e);
      });
      
      // Also listen for Trix's attachment-remove event as a backup
      editor.addEventListener("trix-attachment-remove", (e) => {
        const attachment = e.attachment;
        if (attachment) {
          // Try to extract blob ID from attachment attributes
          const attData = attachment.getAttributes();
          const blobId = attData["data-trix-blob-id"] || attData.sgid;
          if (blobId) {
            this.deleteAttachment(blobId);
          }
        }
      });

      // Handle attachment interactions
      editor.addEventListener("click", (e) => {
        // Find attachment figure
        const attachment = e.target.closest("figure[data-trix-attachment]");
        if (!attachment) return;

        // Handle delete button click
        if (
          e.target.closest(".attachment-delete") ||
          e.target.classList.contains("attachment-delete") ||
          e.target.closest("button.attachment-delete")
        ) {
          e.preventDefault();
          e.stopPropagation();
          e.stopImmediatePropagation();
          this.deleteAttachmentChip(attachment);
          return false;
        }

        // Handle attachment clicks to open files (but not if clicking the delete button)
        // Try our custom data attribute first, then fall back to Trix's href
        const attachmentData = attachment.getAttribute("data-file-attachment");
        if (attachmentData) {
          try {
            const data = JSON.parse(attachmentData);
            if (data.url) {
              e.preventDefault();
              window.open(data.url, "_blank");
            }
          } catch (err) {
            console.error("Failed to parse attachment data:", err);
          }
        } else {
          // Fallback to Trix's href
          const link = attachment.querySelector("a[href]");
          if (link && link.href) {
            e.preventDefault();
            window.open(link.href, "_blank");
          }
        }
      });

      // Handle backspace/delete key to remove entire chip
      editor.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" || e.key === "Delete") {
          const selection = window.getSelection();
          if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);

            // Check if cursor is inside a chip (shouldn't be editable, but check anyway)
            const chip = this.findChipAtCursor(range, editor);
            if (chip) {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              this.deleteAttachmentChip(chip);
              return false;
            }

            if (range.collapsed) {
              // For Backspace, find chip before cursor
              if (e.key === "Backspace") {
                const chipBefore = this.findChipBeforeCursor(range, editor);
                if (chipBefore) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.stopImmediatePropagation();
                  this.deleteAttachmentChip(chipBefore);
                  return false;
                }
              }
              // For Delete, find chip after cursor
              if (e.key === "Delete") {
                const chipAfter = this.findChipAfterCursor(range, editor);
                if (chipAfter) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.stopImmediatePropagation();
                  this.deleteAttachmentChip(chipAfter);
                  return false;
                }
              }
            } else {
              // If text is selected, check if it includes an attachment
              const chip =
                range.commonAncestorContainer.closest?.(
                  "figure[data-trix-attachment]"
                ) ||
                (range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE &&
                  range.commonAncestorContainer.tagName === "FIGURE" &&
                  range.commonAncestorContainer.hasAttribute(
                    "data-trix-attachment"
                  )) ||
                range.startContainer.closest?.(
                  "figure[data-trix-attachment]"
                ) ||
                range.endContainer.closest?.("figure[data-trix-attachment]");
              if (chip) {
                e.preventDefault();
                e.stopPropagation();
                e.stopImmediatePropagation();
                this.deleteAttachmentChip(chip);
                return false;
              }
            }
          }
        }

        // Prevent editing inside chips
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
          const selection = window.getSelection();
          if (selection && selection.rangeCount > 0) {
            const range = selection.getRangeAt(0);
            const chip = this.findChipAtCursor(range, editor);
            if (chip) {
              e.preventDefault();
              e.stopPropagation();
              e.stopImmediatePropagation();
              // Move cursor outside chip
              const chipWrapper = chip.closest("[data-trix-cursor-target]");
              if (chipWrapper) {
                range.setStartAfter(chipWrapper);
                range.collapse(true);
                selection.removeAllRanges();
                selection.addRange(range);
              }
              return false;
            }
          }
        }
      });

      // Initialize previousBlobIds from current content
      if (editor.innerHTML) {
        this.previousBlobIds = this.extractBlobIds(editor.innerHTML);
      }
    };

    // Try immediately, then retry if needed
    setupListeners();
  }

  async handleAttachClick() {
    console.log("handleAttachClick called");
    // Prevent any default behavior
    if (this.fileInput) {
      // Reset the input first to ensure clean state
      this.fileInput.value = "";
      // Use a small timeout to ensure Trix's handlers have been prevented
      setTimeout(() => {
        if (this.fileInput) {
          this.fileInput.click();
        }
      }, 0);
    }
  }

  async handleFileSelect(event) {
    console.log("handleFileSelect called", event);

    // Stop all event propagation immediately
    event.stopPropagation();
    event.stopImmediatePropagation();
    event.preventDefault();

    const file = event.target.files[0];
    const input = event.target;

    console.log("Selected file:", file?.name);

    if (!file) {
      // Reset input if no file selected
      setTimeout(() => {
        input.value = "";
      }, 0);
      return;
    }

    // Store file reference before resetting input
    const fileToUpload = file;

    // Immediately reset input to prevent reopening - do this synchronously
    input.value = "";

    // Also create a new input to replace the old one (nuclear option)
    const newInput = document.createElement("input");
    newInput.type = "file";
    newInput.style.display = "none";
    newInput.setAttribute("data-trix-file-input", "true");
    newInput.addEventListener(
      "change",
      (e) => {
        console.log("File input change event fired (new)");
        e.stopPropagation();
        e.stopImmediatePropagation();
        this.handleFileSelect(e);
      },
      true
    );
    newInput.addEventListener(
      "trix-file-accept",
      (e) => {
        console.log("Preventing trix-file-accept (new)");
        e.preventDefault();
        e.stopPropagation();
        return false;
      },
      true
    );

    // Replace old input with new one
    if (this.fileInput.parentNode) {
      this.fileInput.parentNode.replaceChild(newInput, this.fileInput);
    }
    this.fileInput = newInput;

    try {
      await this.uploadFile(fileToUpload);
      console.log("Upload completed successfully");
    } catch (error) {
      console.error("Upload error:", error);
      this.hideProgress();
      alert(error.message || "Failed to upload file. Please try again.");
    }
  }

  async uploadFile(file) {
    // Show progress popup
    this.showProgress(0);

    const formData = new FormData();
    formData.append("file", file);

    // Create XMLHttpRequest for progress tracking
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
              this.insertAttachment(
                response.blob_id,
                response.filename,
                response.url,
                response.content_type
              );
              this.hideProgress();
              resolve(response);
            } else {
              reject(new Error(response.error || "Upload failed"));
            }
          } catch (e) {
            reject(new Error("Failed to parse response"));
          }
        } else {
          try {
            const error = JSON.parse(xhr.responseText);
            reject(new Error(error.error || "Upload failed"));
          } catch (e) {
            reject(new Error(`Upload failed with status ${xhr.status}`));
          }
        }
      });

      xhr.addEventListener("error", () => {
        reject(new Error("Network error during upload"));
      });

      xhr.open("POST", this.uploadUrlValue);
      xhr.setRequestHeader("X-CSRF-Token", this.getCSRFToken());
      xhr.send(formData);
    });
  }

  insertAttachment(blobId, filename, url, contentType) {
    console.log("insertAttachment called", {
      blobId,
      filename,
      url,
      contentType,
    });
    const editor = this.getEditor();
    if (!editor || !editor.editor) {
      console.error("Editor not found or not initialized");
      return;
    }

    // Mark that we're inserting an attachment to prevent trix-change from removing it
    if (this.setInsertingAttachment) {
      this.setInsertingAttachment(true);
    }

    try {
      // Create a Trix attachment object
      // Trix attachments need to be created as attachment objects that Trix recognizes
      const attachment = new Trix.Attachment({
        contentType: contentType,
        filename: filename,
        filesize: 0, // We don't have this, but it's optional
        url: url,
        // Store our blob ID in data attributes
        sgid: blobId, // We can use sgid to store our blob ID
      });

      // Set custom data attributes
      attachment.setAttributes({
        url: url,
        href: url,
        "data-trix-blob-id": blobId,
        "data-file-attachment": JSON.stringify({
          blob_id: blobId,
          filename: filename,
          url: url,
          content_type: contentType,
        }),
      });

      // Insert the attachment using Trix's API
      editor.editor.insertAttachment(attachment);

      console.log("Trix attachment inserted via insertAttachment API");

      // After insertion, customize the rendering
      setTimeout(() => {
        // Find the inserted attachment element by blob ID
        const allFigures = editor.querySelectorAll(
          "figure[data-trix-attachment]"
        );
        let figure = null;

        for (const fig of allFigures) {
          const attData = fig.getAttribute("data-trix-attachment");
          if (attData) {
            try {
              const parsed = JSON.parse(attData);
              if (
                parsed["data-trix-blob-id"] === blobId ||
                parsed.sgid === blobId
              ) {
                figure = fig;
                break;
              }
            } catch (e) {
              // Try URL match as fallback
              if (attData.includes(url.split("?")[0])) {
                figure = fig;
                break;
              }
            }
          }
        }

        // Fallback to last figure if we can't find by ID
        if (!figure && allFigures.length > 0) {
          figure = allFigures[allFigures.length - 1];
        }

        if (figure) {
          this.customizeTrixAttachment(figure, blobId, filename, url);
        }

        // Re-enable trix-change handling
        if (this.setInsertingAttachment) {
          this.setInsertingAttachment(false);
        }
      }, 100);

      console.log("Attachment insertion process completed");
    } catch (error) {
      console.error("Error inserting attachment:", error);
      if (this.setInsertingAttachment) {
        this.setInsertingAttachment(false);
      }
      alert("Failed to insert attachment. Please try again.");
    }
  }

  customizeTrixAttachment(attachmentElement, blobId, filename, url) {
    // Trix creates its own structure with figure > a > figcaption
    // We'll just add our data attributes and delete button, CSS handles the styling
    const figure =
      attachmentElement.closest("figure[data-trix-attachment]") ||
      attachmentElement;

    if (!figure) {
      console.warn("Could not find figure element");
      return;
    }

    // Store our blob ID for deletion tracking
    figure.setAttribute("data-trix-blob-id", blobId);
    figure.setAttribute(
      "data-file-attachment",
      JSON.stringify({
        blob_id: blobId,
        filename: filename,
        url: url,
      })
    );

    // Add our custom delete button
    const figcaption = figure.querySelector("figcaption.attachment__caption");
    if (figcaption) {
      if (!figcaption.querySelector(".attachment-delete")) {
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
          this.deleteAttachmentChip(figure);
        });

        figcaption.appendChild(deleteButton);
      }
    }

    // Make it non-editable
    this.configureAttachmentChip(figure, blobId);

    console.log("Trix attachment customized");
  }

  configureAttachmentChip(figure, blobId) {
    // Ensure figure is non-editable (Trix should handle this, but make sure)
    figure.setAttribute("contenteditable", "false");

    // Prevent text input inside attachment
    const preventEdit = (e) => {
      if (
        e.target.closest("figure[data-trix-attachment]") &&
        !e.target.closest(".attachment-delete")
      ) {
        e.preventDefault();
        e.stopPropagation();
        return false;
      }
    };

    // Add event listeners to prevent editing
    figure.addEventListener("input", preventEdit, true);
    figure.addEventListener("beforeinput", preventEdit, true);
  }

  handleTrixChange(event) {
    // Get the editor content
    const editor = this.getEditor();
    if (!editor) return;

    const currentBlobIds = this.extractBlobIds(editor.innerHTML);

    // Skip if previousBlobIds hasn't been initialized yet
    if (!this.previousBlobIds) {
      this.previousBlobIds = currentBlobIds;
      return;
    }

    // Find removed blob IDs
    const removedBlobIds = this.previousBlobIds.filter(
      (id) => !currentBlobIds.includes(id)
    );

    // Delete removed attachments
    removedBlobIds.forEach((blobId) => {
      this.deleteAttachment(blobId);
    });

    // Update previous blob IDs
    this.previousBlobIds = currentBlobIds;
  }

  extractBlobIds(html) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(html, "text/html");
    const blobIds = new Set();
    
    // First, look for elements with data-trix-blob-id attribute (our custom attribute)
    const directBlobIds = doc.querySelectorAll("[data-trix-blob-id]");
    directBlobIds.forEach((el) => {
      const id = el.getAttribute("data-trix-blob-id");
      if (id) blobIds.add(id);
    });
    
    // Also parse Trix's data-trix-attachment JSON to extract blob IDs
    const trixAttachments = doc.querySelectorAll("figure[data-trix-attachment]");
    trixAttachments.forEach((figure) => {
      const attData = figure.getAttribute("data-trix-attachment");
      if (attData) {
        try {
          const parsed = JSON.parse(attData);
          // Check for our blob ID in various places
          if (parsed["data-trix-blob-id"]) {
            blobIds.add(String(parsed["data-trix-blob-id"]));
          } else if (parsed.sgid) {
            // We use sgid to store blob ID when creating attachments
            blobIds.add(String(parsed.sgid));
          }
        } catch (e) {
          // If JSON parsing fails, skip this attachment
        }
      }
    });
    
    return Array.from(blobIds).filter((id) => id); // Filter out null/undefined
  }

  findChipAtCursor(range, editor) {
    // Check if cursor is inside an attachment
    let node = range.startContainer;
    let current = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (current && current !== editor) {
      if (
        current.tagName === "FIGURE" &&
        current.hasAttribute("data-trix-attachment")
      ) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  findChipBeforeCursor(range, editor) {
    // Walk backwards to find attachment figure
    let node = range.startContainer;
    let offset = range.startOffset;

    if (node.nodeType === Node.TEXT_NODE && offset === 0) {
      let prev = node.previousSibling;
      while (prev) {
        if (prev.nodeType === Node.ELEMENT_NODE) {
          const figure =
            prev.tagName === "FIGURE" &&
            prev.hasAttribute("data-trix-attachment")
              ? prev
              : prev.querySelector("figure[data-trix-attachment]");
          if (figure) return figure;
        }
        prev = prev.previousSibling;
      }
    }

    let current = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (current && current !== editor) {
      let prev = current.previousSibling;
      while (prev) {
        if (prev.nodeType === Node.ELEMENT_NODE) {
          const figure =
            prev.tagName === "FIGURE" &&
            prev.hasAttribute("data-trix-attachment")
              ? prev
              : prev.querySelector("figure[data-trix-attachment]");
          if (figure) return figure;
        }
        prev = prev.previousSibling;
      }
      current = current.parentElement;
    }

    return null;
  }

  findChipAfterCursor(range, editor) {
    // Walk forwards to find attachment figure
    let node = range.startContainer;
    let offset = range.startOffset;

    if (
      node.nodeType === Node.TEXT_NODE &&
      offset === node.textContent.length
    ) {
      let next = node.nextSibling;
      while (next) {
        if (next.nodeType === Node.ELEMENT_NODE) {
          const figure =
            next.tagName === "FIGURE" &&
            next.hasAttribute("data-trix-attachment")
              ? next
              : next.querySelector("figure[data-trix-attachment]");
          if (figure) return figure;
        }
        next = next.nextSibling;
      }
    }

    let current = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    while (current && current !== editor) {
      let next = current.nextSibling;
      while (next) {
        if (next.nodeType === Node.ELEMENT_NODE) {
          const figure =
            next.tagName === "FIGURE" &&
            next.hasAttribute("data-trix-attachment")
              ? next
              : next.querySelector("figure[data-trix-attachment]");
          if (figure) return figure;
        }
        next = next.nextSibling;
      }
      current = current.parentElement;
    }

    return null;
  }

  deleteAttachmentChip(chipElement) {
    if (!chipElement) return;

    // Extract blob ID before removing
    const blobId = chipElement.getAttribute("data-trix-blob-id");

    // Remove the figure
    chipElement.remove();

    // Trigger Trix change to update content
    const editor = this.getEditor();
    if (editor && editor.editor) {
      setTimeout(() => {
        editor.dispatchEvent(new Event("trix-change", { bubbles: true }));
      }, 10);
    }

    // Delete file from R2
    if (blobId) {
      this.deleteAttachment(blobId);
    }

    // Update previousBlobIds
    if (this.previousBlobIds) {
      this.previousBlobIds = this.previousBlobIds.filter((id) => id !== blobId);
    }
  }

  async deleteAttachment(blobId) {
    if (!blobId) return;

    try {
      // Replace the placeholder in the URL template
      const url = this.deleteUrlValue.replace(/__BLOB_ID__/g, blobId);
      const response = await fetch(url, {
        method: "DELETE",
        headers: {
          "X-CSRF-Token": this.getCSRFToken(),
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

  getCSRFToken() {
    const token = document.querySelector('meta[name="csrf-token"]');
    return token ? token.getAttribute("content") : "";
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }

  disconnect() {
    if (this.fileInput) {
      this.fileInput.remove();
    }
    if (this.progressPopup) {
      this.progressPopup.remove();
    }
    if (this.fileInputObserver) {
      this.fileInputObserver.disconnect();
    }
  }
}
