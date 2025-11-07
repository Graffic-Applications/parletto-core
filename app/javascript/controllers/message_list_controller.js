import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["messages", "topSentinel"];
  static values = {
    messagesUrl: String,
    oldestId: Number,
    hasMore: Boolean,
  };

  connect() {
    // Infinite scroll state
    this.isLoadingOlder = false;
    this.initialScrollComplete = false;

    this.onScrollHandler = this.onScroll.bind(this);
    this.messagesTarget.addEventListener("scroll", this.onScrollHandler);
    this.initialScrollComplete = true;
  }

  disconnect() {
    if (this.onScrollHandler) {
      this.messagesTarget.removeEventListener("scroll", this.onScrollHandler);
    }
  }

  onScroll() {
    if (
      !this.hasMoreValue ||
      this.isLoadingOlder ||
      !this.initialScrollComplete
    )
      return;
    // If near the top, load older messages
    if (this.messagesTarget.scrollTop <= 80) {
      this.loadOlderMessages();
    }
  }

  showTopLoader(show) {
    if (!this.hasTopSentinelTarget) return;
    this.topSentinelTarget.classList.toggle("hidden", !show);
  }

  loadOlderMessages() {
    if (!this.messagesUrlValue || !this.oldestIdValue) return;
    this.isLoadingOlder = true;
    this.showTopLoader(true);

    const container = this.messagesTarget;
    const prevScrollHeight = container.scrollHeight;
    const prevScrollTop = container.scrollTop;

    const url = `${this.messagesUrlValue}?before_id=${this.oldestIdValue}`;
    fetch(url, {
      headers: {
        Accept: "application/json",
        "X-Requested-With": "XMLHttpRequest",
      },
      credentials: "same-origin",
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!data.success) return;

        if (data.html && data.html.length > 0) {
          // Create a wrapper to parse HTML and prepend
          const wrapper = document.createElement("div");
          wrapper.innerHTML = data.html;

          // Insert after the top sentinel if present
          const insertionPoint = this.hasTopSentinelTarget
            ? this.topSentinelTarget.nextSibling
            : container.firstChild;

          const fragments = Array.from(wrapper.childNodes);
          fragments.forEach((node) => {
            container.insertBefore(node, insertionPoint);
          });

          // Update cursor and has_more
          if (data.oldest_id) this.oldestIdValue = parseInt(data.oldest_id, 10);
          this.hasMoreValue = !!data.has_more;

          // Maintain scroll position relative to content
          const newScrollHeight = container.scrollHeight;
          const delta = newScrollHeight - prevScrollHeight;
          const newScrollTop = prevScrollTop + delta;
          container.scrollTop = newScrollTop;
        } else {
          // No HTML means no more
          this.hasMoreValue = false;
        }
      })
      .catch((e) => console.error("Failed to load older messages:", e))
      .finally(() => {
        this.isLoadingOlder = false;
        this.showTopLoader(false);
      });
  }

  removeNoMessagesPlaceholder() {
    // Remove the "No messages yet" placeholder if it exists
    const noMessagesPlaceholder =
      this.messagesTarget.querySelector(".text-center.py-12");
    if (noMessagesPlaceholder) {
      noMessagesPlaceholder.remove();
    }

    // Ensure we have a proper messages container
    let messagesContainer = this.messagesTarget.querySelector(".space-y-4");
    if (!messagesContainer) {
      messagesContainer = document.createElement("div");
      messagesContainer.className = "space-y-4";
      this.messagesTarget.appendChild(messagesContainer);
    }
  }
}
