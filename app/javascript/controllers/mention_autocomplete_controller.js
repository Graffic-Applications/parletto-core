import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["editor", "dropdown", "list"];
  static values = {
    channelId: Number,
    membersUrl: String,
  };

  connect() {
    console.log("Mention autocomplete controller connected");
    this.members = [];
    this.filteredMembers = [];
    this.selectedIndex = -1;
    this.isOpen = false;
    this.currentQuery = "";

    // Load members when controller connects
    this.loadMembers();

    // Wait for Trix editor to be ready
    this.waitForTrixEditor();

    // Set up Trix custom attributes for mentions
    this.setupTrixAttributes();
  }

  disconnect() {
    if (this.editorTarget) {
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

  handleKeydown(event) {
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
      this.insertMention(member.name);
    }
  }

  selectMemberAtIndex(index) {
    const member = this.filteredMembers[index];
    if (member) {
      this.insertMention(member.name);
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
}
