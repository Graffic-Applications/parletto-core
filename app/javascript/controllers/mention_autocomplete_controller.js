import { Controller } from "@hotwired/stimulus";
import { buildTrimmedSubmission } from "utils/message_submission";

export default class extends Controller {
  static targets = [
    "editor",
    "dropdown",
    "list",
    "input",
    "chips",
    "messageForm",
    "form",
    "trixEditor",
    "submitButton",
    "messagesContainer",
    "emptyState",
    "messages",
  ];
  static values = {
    channelId: Number,
    membersUrl: String,
    plain: { type: Boolean, default: false },
  };

  connect() {
    console.log("Mention autocomplete controller connected");
    this.members = [];
    this.filteredMembers = [];
    this.selectedIndex = -1;
    this.isOpen = false;
    this.currentQuery = "";
    this.existingChannelId = null;
    this.currentMemberIds = [];

    // Load members when controller connects
    this.loadMembers();

    if (this.plainValue) {
      this.setupPlainInputListeners();
      this.setupFormSubmitHandler();
      // Set initial message form state
      setTimeout(() => this.updateMessageFormState(), 200);
    } else {
      // Wait for Trix editor to be ready
      this.waitForTrixEditor();
      // Set up Trix custom attributes for mentions
      this.setupTrixAttributes();
    }
  }

  disconnect() {
    if (!this.plainValue && this.editorTarget) {
      this.editorTarget.removeEventListener(
        "trix-change",
        this.handleEditorChange.bind(this)
      );
      this.editorTarget.removeEventListener(
        "keydown",
        this.handleKeydown.bind(this)
      );
      this.editorTarget.removeEventListener("blur", this.handleBlur.bind(this));
    }
    if (this.plainValue && this.hasInputTarget) {
      this.inputTarget.removeEventListener("input", this.handlePlainInputBound);
      this.inputTarget.removeEventListener(
        "keydown",
        this.handleKeydown.bind(this)
      );
      this.inputTarget.removeEventListener("blur", this.handleBlur.bind(this));
    }
  }

  setupPlainInputListeners() {
    this.handlePlainInputBound = this.handlePlainInput.bind(this);
    if (this.hasInputTarget) {
      this.inputTarget.addEventListener("input", this.handlePlainInputBound);
      this.inputTarget.addEventListener(
        "keydown",
        this.handleKeydown.bind(this)
      );
      this.inputTarget.addEventListener("blur", this.handleBlur.bind(this));
    }
  }

  setupFormSubmitHandler() {
    if (this.hasFormTarget) {
      this.formTarget.addEventListener(
        "submit",
        this.handleFormSubmit.bind(this)
      );
    }
  }

  updateFormAction() {
    if (this.hasFormTarget) {
      // If viewing existing 1-on-1 DM, change form to submit to messages endpoint
      if (this.existingChannelId && this.currentMemberIds.length === 1) {
        // Change form action to messages endpoint
        const messagesUrl = `/channels/${this.existingChannelId}/messages`;
        this.formTarget.action = messagesUrl;
        this.formTarget.method = "post";

        // Remove member_ids hidden inputs since we're posting to existing channel
        const memberInputs = this.formTarget.querySelectorAll(
          'input[name="member_ids[]"]'
        );
        memberInputs.forEach((input) => input.remove());
      } else {
        // Reset to create_dm endpoint
        this.formTarget.action = "/dms";
        this.formTarget.method = "post";

        // Ensure member_ids inputs exist for create_dm
        if (this.currentMemberIds.length > 0) {
          this.currentMemberIds.forEach((memberId) => {
            const existingInput = this.formTarget.querySelector(
              `input[name="member_ids[]"][value="${memberId}"]`
            );
            if (!existingInput) {
              const hidden = document.createElement("input");
              hidden.type = "hidden";
              hidden.name = "member_ids[]";
              hidden.value = memberId;
              this.formTarget.appendChild(hidden);
            }
          });
        }
      }
    }
  }

  async handleFormSubmit(event) {
    // If we're submitting to existing channel, handle it manually
    if (this.existingChannelId && this.currentMemberIds.length === 1) {
      event.preventDefault();

      // Get the Trix editor element
      const trixEditor =
        this.trixEditorTarget?.parentElement?.querySelector("trix-editor");

      // Build properly formatted form data using the utility function
      const { content, formData, isBlank } = buildTrimmedSubmission({
        form: this.formTarget,
        contentElement: trixEditor,
      });

      if (isBlank) {
        return false;
      }

      try {
        const response = await fetch(this.formTarget.action, {
          method: "POST",
          body: formData,
          headers: {
            "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
              .content,
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
          credentials: "same-origin",
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        const data = await response.json();

        if (data.success !== false) {
          // Redirect to the channel page
          window.location.href = `/channels/${this.existingChannelId}`;
        }
      } catch (error) {
        console.error("Failed to send message:", error);
        alert("Failed to send message. Please try again.");
      }
      return false;
    }
    // Otherwise, let the form submit normally to create_dm
  }

  async reloadExistingMessages() {
    if (!this.existingChannelId) return;

    try {
      const response = await fetch(
        `${window.location.origin}/dms/check_existing?${new URLSearchParams(
          this.currentMemberIds.map((id) => ["member_ids[]", id])
        )}`
      );
      const data = await response.json();

      if (data.exists && data.messages_html) {
        this.showMessages(data.messages_html);
      }
    } catch (error) {
      console.error("Failed to reload messages:", error);
    }
  }

  waitForTrixEditor() {
    // Wait for Trix editor to be fully loaded
    const checkEditor = () => {
      if (this.editorTarget && this.editorTarget.editor) {
        console.log("Trix editor found, setting up event listeners");
        this.setupEventListeners();
      } else {
        console.log("Trix editor not ready yet, retrying...");
        setTimeout(checkEditor, 100);
      }
    };
    checkEditor();
  }

  setupEventListeners() {
    // Listen for Trix editor events
    this.editorTarget.addEventListener(
      "trix-change",
      this.handleEditorChange.bind(this)
    );
    this.editorTarget.addEventListener(
      "keydown",
      this.handleKeydown.bind(this)
    );
    this.editorTarget.addEventListener("blur", this.handleBlur.bind(this));
  }

  setupTrixAttributes() {
    // Define a custom attribute for mentions
    Trix.config.textAttributes.mention = {
      tagName: "span",
      className: "mention",
      inheritable: false,
      style: {
        backgroundColor: "#0d9488",
        color: "white",
        padding: "2px 6px",
        borderRadius: "4px",
        fontWeight: "500",
        fontSize: "0.875rem",
        display: "inline-block",
      },
    };
  }

  async loadMembers() {
    try {
      console.log("Loading members from:", this.membersUrlValue);
      const response = await fetch(this.membersUrlValue);
      console.log("Members API response:", response.status);
      if (response.ok) {
        this.members = await response.json();
        console.log("Loaded members:", this.members);
      } else {
        console.error("Failed to load members, status:", response.status);
      }
    } catch (error) {
      console.error("Failed to load members:", error);
    }
  }

  handleEditorChange(event) {
    const editor = event.target;
    const document = editor.editor.getDocument();
    const text = document.toString();
    const selection = editor.editor.getSelectedRange();

    // Find the current word being typed
    const beforeCursor = text.substring(0, selection[0]);
    const mentionMatch = beforeCursor.match(/@(\w*)$/);

    if (mentionMatch) {
      this.currentQuery = mentionMatch[1];
      this.showDropdown();
      this.filterMembers();
    } else {
      this.hideDropdown();
    }
  }

  handlePlainInput(event) {
    this.currentQuery = event.target.value.trim();
    if (this.currentQuery.length > 0) {
      this.showDropdown();
      this.filterMembers();
    } else {
      this.hideDropdown();
    }
  }

  handleKeydown(event) {
    // Handle backspace to delete chips when input is empty (plain mode only)
    if (
      this.plainValue &&
      this.hasInputTarget &&
      event.key === "Backspace" &&
      !this.isOpen
    ) {
      if (
        this.inputTarget.value === "" &&
        this.hasChipsTarget &&
        this.chipsTarget.children.length > 0
      ) {
        event.preventDefault();
        const lastChip = this.chipsTarget.lastElementChild;
        if (lastChip) {
          if (this.hasFormTarget) {
            const hiddenInput = this.formTarget.querySelector(
              `input[type="hidden"][value="${lastChip.dataset.memberId}"]`
            );
            if (hiddenInput) hiddenInput.remove();
          }
          lastChip.remove();

          // Update member IDs list
          this.currentMemberIds = Array.from(this.chipsTarget.children).map(
            (chip) => parseInt(chip.dataset.memberId)
          );

          if (this.chipsTarget.children.length === 0) {
            this.inputTarget.placeholder = "Type a name…";
            this.hideMessages();
            this.updateFormAction();
          } else if (this.plainValue && this.currentMemberIds.length === 1) {
            // Check for existing DM when back to 1 recipient
            this.checkExistingDM();
          } else if (this.currentMemberIds.length > 1) {
            // More than one recipient - clear existing channel
            this.existingChannelId = null;
            this.hideMessages();
            this.updateFormAction();
          } else {
            this.updateFormAction();
          }

          // Update message form state
          this.updateMessageFormState();
        }
        return;
      }
    }

    if (!this.isOpen) return;

    switch (event.key) {
      case "ArrowDown":
        event.preventDefault();
        this.navigateDown();
        break;
      case "ArrowUp":
        event.preventDefault();
        this.navigateUp();
        break;
      case "Enter":
        event.preventDefault();
        this.selectMember();
        break;
      case "Escape":
        event.preventDefault();
        this.hideDropdown();
        break;
      case "Tab":
        // Allow tab to select the current member
        if (this.selectedIndex >= 0) {
          event.preventDefault();
          this.selectMember();
        }
        break;
    }
  }

  handleBlur() {
    // Delay hiding to allow clicking on dropdown items
    setTimeout(() => {
      this.hideDropdown();
    }, 150);
  }

  showDropdown() {
    if (!this.isOpen) {
      this.isOpen = true;
      this.dropdownTarget.classList.remove("hidden");
      this.positionDropdown();
    }
  }

  hideDropdown() {
    this.isOpen = false;
    this.selectedIndex = -1;
    this.dropdownTarget.classList.add("hidden");
  }

  positionDropdown() {
    if (this.plainValue && this.hasInputTarget) {
      // Position dropdown below the input for plain mode
      const input = this.inputTarget;
      const rect = input.getBoundingClientRect();
      this.dropdownTarget.style.position = "fixed";
      this.dropdownTarget.style.top = `${rect.bottom + 4}px`;
      this.dropdownTarget.style.left = `${rect.left}px`;
      this.dropdownTarget.style.width = `${Math.max(rect.width, 200)}px`;
      this.dropdownTarget.style.zIndex = "9999";
    } else {
      // Original Trix editor positioning
      const editor = this.editorTarget;
      const rect = editor.getBoundingClientRect();

      // Find the Trix toolbar to position dropdown right below it
      const toolbar = editor.querySelector("trix-toolbar");
      let toolbarRect;

      if (toolbar) {
        toolbarRect = toolbar.getBoundingClientRect();
      } else {
        // Fallback: position just above the editor
        toolbarRect = { top: rect.top, left: rect.left, width: rect.width };
      }

      console.log("toolbarRect:", toolbarRect);
      // Position dropdown above the toolbar (bottom of dropdown aligned to top of toolbar)
      this.dropdownTarget.style.position = "absolute";
      this.dropdownTarget.style.bottom = `${
        window.innerHeight - toolbarRect.top + 50
      }px`; // 2px gap above toolbar
      this.dropdownTarget.style.left = `0px`;
      this.dropdownTarget.style.width = `${Math.max(toolbarRect.width, 200)}px`;
      this.dropdownTarget.style.zIndex = "9999";
    }
  }

  filterMembers() {
    if (!this.currentQuery) {
      this.filteredMembers = this.members;
    } else {
      this.filteredMembers = this.members.filter((member) =>
        member.name.toLowerCase().includes(this.currentQuery.toLowerCase())
      );
    }

    // Auto-select the first item (most likely match)
    this.selectedIndex = this.filteredMembers.length > 0 ? 0 : -1;
    this.renderDropdown();
  }

  renderDropdown() {
    this.listTarget.innerHTML = "";

    if (this.filteredMembers.length === 0) {
      const item = document.createElement("div");
      item.className = "px-3 py-2 text-gray-500 text-sm";
      item.textContent = "No members found";
      this.listTarget.appendChild(item);
      return;
    }

    this.filteredMembers.forEach((member, index) => {
      const item = document.createElement("div");
      const isSelected = index === this.selectedIndex;
      item.className = `px-3 py-2 text-sm cursor-pointer transition-colors ${
        isSelected
          ? "bg-teal-500 text-white font-medium"
          : "hover:bg-gray-100 text-gray-700"
      }`;
      item.textContent = member.name;
      item.dataset.index = index;
      item.addEventListener("click", () => this.selectMemberAtIndex(index));
      this.listTarget.appendChild(item);
    });
  }

  navigateDown() {
    if (this.selectedIndex < this.filteredMembers.length - 1) {
      this.selectedIndex++;
      this.renderDropdown();
    }
  }

  navigateUp() {
    if (this.selectedIndex > 0) {
      this.selectedIndex--;
      this.renderDropdown();
    }
  }

  selectMember() {
    if (
      this.selectedIndex >= 0 &&
      this.selectedIndex < this.filteredMembers.length
    ) {
      const member = this.filteredMembers[this.selectedIndex];
      console.log("Selecting member:", member.name);
      if (this.plainValue) {
        this.addRecipient(member);
      } else {
        this.insertMention(member.name);
      }
    }
  }

  selectMemberAtIndex(index) {
    const member = this.filteredMembers[index];
    if (member) {
      if (this.plainValue) {
        this.addRecipient(member);
      } else {
        this.insertMention(member.name);
      }
    }
  }

  insertMention(username) {
    const editor = this.editorTarget;
    const document = editor.editor.getDocument();
    const text = document.toString();
    const selection = editor.editor.getSelectedRange();

    // Find the @ symbol and replace the current query
    const beforeCursor = text.substring(0, selection[0]);
    const mentionMatch = beforeCursor.match(/@(\w*)$/);

    if (mentionMatch) {
      const startPos = selection[0] - mentionMatch[0].length;
      const endPos = selection[0];

      // Select the @query text
      editor.editor.setSelectedRange([startPos, endPos]);

      // Insert the mention with @ symbol
      editor.editor.insertString(`@${username} `);

      // Apply the mention attribute to the inserted text
      setTimeout(() => {
        const newSelection = editor.editor.getSelectedRange();
        const mentionStart = newSelection[0] - `@${username} `.length;
        const mentionEnd = newSelection[0] - 1; // Exclude the space

        // Select the mention text
        editor.editor.setSelectedRange([mentionStart, mentionEnd]);

        // Apply the mention attribute
        editor.editor.activateAttribute("mention");

        // Move cursor to after the mention
        editor.editor.setSelectedRange([mentionEnd + 1, mentionEnd + 1]);
      }, 10);

      console.log(`Inserted mention: @${username}`);
    }

    this.hideDropdown();
  }

  addRecipient(member) {
    // Prevent duplicates
    const existing =
      this.hasChipsTarget &&
      this.chipsTarget.querySelector(`[data-member-id="${member.id}"]`);
    if (!existing && this.hasChipsTarget) {
      const chip = document.createElement("span");
      chip.className =
        "inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-sm font-medium";
      chip.style.backgroundColor = "#0d9488";
      chip.style.color = "white";
      chip.dataset.memberId = member.id;
      chip.textContent = member.name;
      const removeBtn = document.createElement("button");
      removeBtn.type = "button";
      removeBtn.className =
        "text-white hover:text-gray-200 ml-1 cursor-pointer leading-none";
      removeBtn.style.lineHeight = "1";
      removeBtn.innerHTML = "&times;";
      removeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        if (this.hasFormTarget) {
          const hiddenInput = this.formTarget.querySelector(
            `input[type="hidden"][value="${member.id}"]`
          );
          if (hiddenInput) hiddenInput.remove();
        }
        chip.remove();

        // Update member IDs list
        this.currentMemberIds = Array.from(this.chipsTarget.children).map(
          (chip) => parseInt(chip.dataset.memberId)
        );

        // Check for existing DM when back to 1 recipient
        if (this.plainValue && this.currentMemberIds.length === 1) {
          this.checkExistingDM();
        } else if (this.currentMemberIds.length === 0) {
          this.hideMessages();
          this.updateFormAction();
        } else if (this.currentMemberIds.length > 1) {
          // More than one recipient - clear existing channel
          this.existingChannelId = null;
          this.hideMessages();
          this.updateFormAction();
        } else {
          this.updateFormAction();
        }

        // Update message form state
        this.updateMessageFormState();

        // Update placeholder when last chip is removed
        if (this.hasInputTarget && this.chipsTarget.children.length === 0) {
          this.inputTarget.placeholder = "Type a name…";
        }
      });
      chip.appendChild(removeBtn);
      this.chipsTarget.appendChild(chip);

      // Add hidden input to the message form
      if (this.hasFormTarget) {
        const hidden = document.createElement("input");
        hidden.type = "hidden";
        hidden.name = "member_ids[]";
        hidden.value = member.id;
        this.formTarget.appendChild(hidden);
      }
    }

    // Update member IDs list
    this.currentMemberIds = Array.from(this.chipsTarget.children).map((chip) =>
      parseInt(chip.dataset.memberId)
    );

    // Check for existing 1-on-1 DM when exactly one other recipient is selected
    if (this.plainValue && this.currentMemberIds.length === 1) {
      this.checkExistingDM();
    } else if (this.currentMemberIds.length > 1) {
      // More than one recipient - clear existing channel and show empty state
      this.existingChannelId = null;
      this.hideMessages();
      this.updateFormAction();
    } else {
      this.updateFormAction();
    }

    // Enable message form when first recipient is added
    this.updateMessageFormState();

    if (this.hasInputTarget) {
      this.inputTarget.value = "";
      // Update placeholder visibility
      if (this.chipsTarget.children.length > 0) {
        this.inputTarget.placeholder = "Add another person…";
      } else {
        this.inputTarget.placeholder = "Type a name…";
      }
    }
    this.currentQuery = "";
    this.hideDropdown();
  }

  async checkExistingDM() {
    if (this.currentMemberIds.length !== 1) return;

    try {
      const params = new URLSearchParams();
      this.currentMemberIds.forEach((id) => params.append("member_ids[]", id));

      const response = await fetch(
        `${window.location.origin}/dms/check_existing?${params}`
      );
      const data = await response.json();

      if (data.exists && data.messages_html) {
        this.existingChannelId = data.channel_id;
        this.showMessages(data.messages_html);
        this.updateFormAction();
      } else {
        this.existingChannelId = null;
        this.hideMessages();
      }
    } catch (error) {
      console.error("Failed to check existing DM:", error);
    }
  }

  showMessages(html) {
    if (this.hasMessagesTarget && this.hasEmptyStateTarget) {
      this.messagesTarget.innerHTML = html;
      this.messagesTarget.style.display = "block";
      this.emptyStateTarget.style.display = "none";

      // Scroll to bottom
      if (this.hasMessagesContainerTarget) {
        this.messagesContainerTarget.scrollTop =
          this.messagesContainerTarget.scrollHeight;
      }
    }
  }

  hideMessages() {
    if (this.hasMessagesTarget && this.hasEmptyStateTarget) {
      this.messagesTarget.style.display = "none";
      this.emptyStateTarget.style.display = "flex";
      this.existingChannelId = null;
    }
  }

  updateMessageFormState() {
    const hasRecipients =
      this.hasChipsTarget && this.chipsTarget.children.length > 0;

    // Enable/disable Trix editor
    if (this.hasTrixEditorTarget) {
      const textarea = this.trixEditorTarget;
      // Find the actual Trix editor element (sibling to textarea)
      const trixEditorElement =
        textarea.parentElement.querySelector("trix-editor");

      if (trixEditorElement) {
        if (hasRecipients) {
          textarea.removeAttribute("disabled");
          trixEditorElement.removeAttribute("contenteditable");
          trixEditorElement.setAttribute("contenteditable", "true");
          trixEditorElement.classList.remove(
            "opacity-50",
            "cursor-not-allowed"
          );
          trixEditorElement.classList.add("cursor-text");
        } else {
          textarea.setAttribute("disabled", "disabled");
          trixEditorElement.removeAttribute("contenteditable");
          trixEditorElement.setAttribute("contenteditable", "false");
          trixEditorElement.classList.add("opacity-50", "cursor-not-allowed");
          trixEditorElement.classList.remove("cursor-text");
        }
      } else {
        // Wait for Trix to initialize
        setTimeout(() => this.updateMessageFormState(), 100);
      }
    }

    // Enable/disable submit button
    if (this.hasSubmitButtonTarget) {
      const button = this.submitButtonTarget;
      if (hasRecipients) {
        button.removeAttribute("disabled");
        button.classList.remove("bg-gray-400", "cursor-not-allowed");
        button.classList.add(
          "bg-teal-600",
          "hover:bg-teal-700",
          "cursor-pointer"
        );
      } else {
        button.setAttribute("disabled", "disabled");
        button.classList.remove(
          "bg-teal-600",
          "hover:bg-teal-700",
          "cursor-pointer"
        );
        button.classList.add("bg-gray-400", "cursor-not-allowed");
      }
    }
  }
}
