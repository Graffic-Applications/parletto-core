import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = [
    "searchInput",
    "results",
    "loading",
    "empty",
    "addMembersDialog",
    "errorMessages",
    "errorList",
  ];
  static values = {
    searchUrl: String,
    createUrl: String,
    membersUrl: String,
  };

  connect() {
    this.searchUrl = this.searchUrlValue || "/channels/search";
    this.createUrl = this.createUrlValue || "/channels";
    this.searchTimeout = null;
    this.createdChannelId = null;
    this.createdChannelName = null;

    // Focus search input when page loads
    setTimeout(() => {
      if (this.hasSearchInputTarget) {
        this.searchInputTarget.focus();
      }
    }, 100);
  }

  search() {
    // Debounce search requests
    if (this.searchTimeout) {
      clearTimeout(this.searchTimeout);
    }

    this.searchTimeout = setTimeout(() => {
      this.performSearch();
    }, 500);
  }

  async performSearch() {
    const query = this.hasSearchInputTarget
      ? this.searchInputTarget.value.trim()
      : "";

    // Show loading state
    this.showLoading();
    this.hideResults();
    this.hideEmpty();

    try {
      const url = new URL(this.searchUrl, window.location.origin);
      if (query) {
        url.searchParams.set("q", query);
      }

      const response = await fetch(url.toString(), {
        method: "GET",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Accept: "application/json",
          "X-CSRF-Token": getCSRFToken(),
        },
      });

      if (response.ok) {
        const data = await response.json();
        this.displayResults(data.channels || [], query);
      } else {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
    } catch (error) {
      console.error("Error searching channels:", error);
      this.showError("An error occurred while searching. Please try again.");
    } finally {
      this.hideLoading();
    }
  }

  displayResults(channels, query) {
    this.hideEmpty();
    this.resultsTarget.innerHTML = "";

    // Check if there's an exact match (case-insensitive) for the query
    const hasExactMatch =
      query &&
      channels.some(
        (channel) => channel.name.toLowerCase() === query.toLowerCase()
      );

    // Show "Create Channel" option at top if query exists and there's no exact match
    if (query && query.length >= 2 && !hasExactMatch) {
      const createOption = this.createChannelOption(query);
      this.resultsTarget.appendChild(createOption);
    }

    // Display existing channels
    if (channels.length === 0 && !query) {
      this.showEmpty();
      return;
    }

    channels.forEach((channel) => {
      const channelElement = this.createChannelElement(channel);
      this.resultsTarget.appendChild(channelElement);
    });

    this.showResults();
  }

  createChannelOption(query) {
    const div = document.createElement("div");
    div.className =
      "flex items-center justify-between p-3 border-b border-gray-200 hover:bg-gray-100 transition-colors cursor-pointer bg-teal-50";
    div.setAttribute("data-action", "click->channel-new#createChannel");
    div.setAttribute("data-channel-name", this.escapeHtml(query));
    div.innerHTML = `
      <div class="flex-1">
        <div class="flex items-center gap-2">
          <span class="text-teal-600 font-bold text-sm">+</span>
          <span class="text-gray-900 font-medium">Create Channel "${this.escapeHtml(
            query
          )}"</span>
        </div>
        <div class="text-xs text-gray-500 mt-1">
          Create a new channel with this name
        </div>
      </div>
      <button
        type="button"
        class="bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors"
        data-action="click->channel-new#createChannel; event.stopPropagation()"
        data-channel-name="${this.escapeHtml(query)}"
      >
        Create
      </button>
    `;
    return div;
  }

  createChannelElement(channel) {
    const div = document.createElement("div");
    div.className =
      "flex items-center justify-between p-3 border-b border-gray-200 hover:bg-gray-50 transition-colors cursor-pointer hover:bg-gray-100";
    div.setAttribute("data-action", "click->channel-new#selectChannel");
    div.setAttribute("data-channel-id", channel.id);
    div.setAttribute("data-is-member", channel.is_member ? "true" : "false");
    div.innerHTML = `
      <div class="flex-1">
        <div class="flex items-center gap-2">
          <span class="text-teal-600 font-bold text-sm">#</span>
          <span class="text-gray-900 font-medium">${this.escapeHtml(
            channel.name
          )}</span>
        </div>
        <div class="text-xs text-gray-500 mt-1">
          ${channel.member_count || 0} member${
      channel.member_count !== 1 ? "s" : ""
    }
        </div>
      </div>
      ${
        channel.is_member
          ? '<span class="text-teal-600 text-sm font-medium">Open</span>'
          : '<button type="button" class="bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors" data-action="click->channel-new#joinChannel; event.stopPropagation()">Join</button>'
      }
    `;
    return div;
  }

  async createChannel(event) {
    const element = event.currentTarget;
    const channelName = element.dataset.channelName;

    // Find the button within the row (if clicking the row) or use the element itself (if clicking the button)
    const button =
      element.tagName === "BUTTON"
        ? element
        : element.querySelector('button[data-action*="createChannel"]');

    const row =
      element.tagName === "BUTTON"
        ? element.closest('[data-action*="createChannel"]')
        : element;

    // Disable button and show loading state
    if (button) {
      button.disabled = true;
      button.textContent = "Creating...";
    }
    if (row) {
      row.style.opacity = "0.6";
      row.style.pointerEvents = "none";
    }

    try {
      const formData = new FormData();
      formData.append("channel[name]", channelName);
      formData.append("channel[kind]", "public_channel");

      const response = await fetch(this.createUrl, {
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
          this.createdChannelId = data.channel.id;
          this.createdChannelName = data.channel.name;
          // Show add members dialog
          this.openAddMembersDialog();
        } else {
          throw new Error(
            data.errors?.join(", ") || "Failed to create channel"
          );
        }
      } else {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.errors?.join(", ") || "Failed to create channel"
        );
      }
    } catch (error) {
      console.error("Error creating channel:", error);
      alert(
        error.message ||
          "An error occurred while creating the channel. Please try again."
      );
      if (button) {
        button.disabled = false;
        button.textContent = "Create";
      }
      if (row) {
        row.style.opacity = "";
        row.style.pointerEvents = "";
      }
    }
  }

  async selectChannel(event) {
    const element = event.currentTarget;
    const channelId = element.dataset.channelId;
    const isMember = element.dataset.isMember === "true";

    if (isMember) {
      // Navigate directly to channel
      window.location.href = `/channels/${channelId}`;
    } else {
      // Join channel first, then navigate
      await this.joinChannelById(channelId);
    }
  }

  async joinChannel(event) {
    event.stopPropagation();
    const button = event.currentTarget;
    const channelId = button.closest("[data-channel-id]").dataset.channelId;

    // Disable button and show loading state
    button.disabled = true;
    button.textContent = "Joining...";

    await this.joinChannelById(channelId);
  }

  async joinChannelById(channelId) {
    try {
      const response = await fetch(`/channels/${channelId}/join`, {
        method: "POST",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Accept: "text/html",
          "X-CSRF-Token": getCSRFToken(),
        },
        redirect: "follow",
      });

      if (response.ok || response.redirected) {
        // Redirect to the channel
        window.location.href = `/channels/${channelId}`;
      } else {
        throw new Error(`HTTP error! status: ${response.status}`);
      }
    } catch (error) {
      console.error("Error joining channel:", error);
      alert("An error occurred while joining the channel. Please try again.");
    }
  }

  openAddMembersDialog() {
    if (this.hasAddMembersDialogTarget) {
      this.addMembersDialogTarget.showModal();
    }
  }

  closeAddMembersDialog() {
    if (this.hasAddMembersDialogTarget) {
      this.addMembersDialogTarget.close();
      // Navigate to channel after closing dialog
      if (this.createdChannelId) {
        window.location.href = `/channels/${this.createdChannelId}`;
      }
    }
  }

  backdropClose(event) {
    // Only close if clicking the backdrop, not the dialog content
    if (event.target === this.addMembersDialogTarget) {
      this.closeAddMembersDialog();
    }
  }

  async addMembers() {
    this.clearErrors();

    // Get selected member IDs from mention-autocomplete controller
    const mentionElement = this.addMembersDialogTarget.querySelector(
      '[data-controller*="mention-autocomplete"]'
    );
    if (!mentionElement) {
      this.showErrors(["Could not find member selection controller"]);
      return;
    }

    const mentionController =
      this.application.getControllerForElementAndIdentifier(
        mentionElement,
        "mention-autocomplete"
      );

    if (!mentionController) {
      this.showErrors(["Could not find member selection controller"]);
      return;
    }

    const memberIds = mentionController.currentMemberIds || [];

    if (memberIds.length === 0) {
      // No members selected, just close and navigate
      this.closeAddMembersDialog();
      return;
    }

    try {
      // Add members to the channel
      const formData = new FormData();
      memberIds.forEach((id) => {
        formData.append("member_ids[]", id);
      });

      const response = await fetch(`/channels/${this.createdChannelId}`, {
        method: "PATCH",
        body: formData,
        headers: {
          "X-Requested-With": "XMLHttpRequest",
          Accept: "application/json",
          "X-CSRF-Token": getCSRFToken(),
        },
      });

      if (response.ok) {
        this.closeAddMembersDialog();
      } else {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(
          errorData.errors?.join(", ") || "Failed to add members"
        );
      }
    } catch (error) {
      console.error("Error adding members:", error);
      this.showErrors([
        error.message ||
          "An error occurred while adding members. Please try again.",
      ]);
    }
  }

  showLoading() {
    if (this.hasLoadingTarget) {
      this.loadingTarget.classList.remove("hidden");
    }
  }

  hideLoading() {
    if (this.hasLoadingTarget) {
      this.loadingTarget.classList.add("hidden");
    }
  }

  showResults() {
    if (this.hasResultsTarget) {
      this.resultsTarget.classList.remove("hidden");
    }
  }

  hideResults() {
    if (this.hasResultsTarget) {
      this.resultsTarget.classList.add("hidden");
    }
  }

  showEmpty() {
    if (this.hasEmptyTarget) {
      this.emptyTarget.classList.remove("hidden");
    }
  }

  hideEmpty() {
    if (this.hasEmptyTarget) {
      this.emptyTarget.classList.add("hidden");
    }
  }

  showError(message) {
    this.hideResults();
    this.hideLoading();
    if (this.hasEmptyTarget) {
      this.emptyTarget.textContent = message;
      this.emptyTarget.classList.remove("hidden");
    }
  }

  showErrors(errors) {
    if (this.hasErrorListTarget) {
      this.errorListTarget.innerHTML = "";
      errors.forEach((error) => {
        const li = document.createElement("li");
        li.textContent = error;
        this.errorListTarget.appendChild(li);
      });
    }
    if (this.hasErrorMessagesTarget) {
      this.errorMessagesTarget.classList.remove("hidden");
    }
  }

  clearErrors() {
    if (this.hasErrorMessagesTarget) {
      this.errorMessagesTarget.classList.add("hidden");
    }
    if (this.hasErrorListTarget) {
      this.errorListTarget.innerHTML = "";
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
}
