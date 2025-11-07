import { Controller } from "@hotwired/stimulus";
import { getCSRFToken } from "utils/csrf_token";

export default class extends Controller {
  static targets = ["modal", "searchInput", "results", "loading", "empty"];
  static values = { searchUrl: String };

  connect() {
    this.searchUrl = this.searchUrlValue || "/channels/search";
    this.searchTimeout = null;
  }

  open() {
    this.modalTarget.classList.remove("hidden");
    this.modalTarget.classList.add("flex");
    document.body.style.overflow = "hidden";
    // Focus search input when modal opens
    setTimeout(() => {
      if (this.hasSearchInputTarget) {
        this.searchInputTarget.focus();
      }
    }, 100);
    // Clear any previous results - don't search until user types
    this.clearResults();
  }

  close() {
    this.modalTarget.classList.add("hidden");
    this.modalTarget.classList.remove("flex");
    document.body.style.overflow = "auto";
    // Clear search input
    if (this.hasSearchInputTarget) {
      this.searchInputTarget.value = "";
    }
    this.clearResults();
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

  search() {
    // Debounce search requests by 50ms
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
        this.displayResults(data.channels || []);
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

  displayResults(channels) {
    if (channels.length === 0) {
      this.showEmpty();
      return;
    }

    this.hideEmpty();
    this.resultsTarget.innerHTML = "";

    channels.forEach((channel) => {
      const channelElement = this.createChannelElement(channel);
      this.resultsTarget.appendChild(channelElement);
    });

    this.showResults();
  }

  createChannelElement(channel) {
    const div = document.createElement("div");
    div.className =
      "flex items-center justify-between p-3 border-b border-gray-200 hover:bg-gray-50 transition-colors";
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
      <button
        type="button"
        class="bg-teal-600 hover:bg-teal-700 text-white text-sm font-medium py-1.5 px-3 rounded-md transition-colors"
        data-action="click->channel-search#joinChannel"
        data-channel-id="${channel.id}"
        data-channel-name="${this.escapeHtml(channel.name)}"
      >
        Join
      </button>
    `;
    return div;
  }

  async joinChannel(event) {
    const button = event.currentTarget;
    const channelId = button.dataset.channelId;
    const channelName = button.dataset.channelName;

    // Disable button and show loading state
    button.disabled = true;
    button.textContent = "Joining...";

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
      button.disabled = false;
      button.textContent = "Join";
      alert("An error occurred while joining the channel. Please try again.");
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

  clearResults() {
    this.hideResults();
    this.hideLoading();
    this.hideEmpty();
    if (this.hasResultsTarget) {
      this.resultsTarget.innerHTML = "";
    }
  }

  escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text;
    return div.innerHTML;
  }
}
