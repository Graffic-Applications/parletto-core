import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static values = {
    notice: String,
    alert: String,
  };

  connect() {
    this.ensureContainer();

    if (this.hasNoticeValue && this.noticeValue) {
      this.show(this.noticeValue, "success");
    }
    if (this.hasAlertValue && this.alertValue) {
      this.show(this.alertValue, "error");
    }
  }

  ensureContainer() {
    if (this.container) return;
    let container = document.getElementById("toast-container");
    if (!container) {
      container = document.createElement("div");
      container.id = "toast-container";
      container.className =
        "fixed bottom-4 right-4 z-50 space-y-2 pointer-events-none";
      document.body.appendChild(container);
    }
    this.container = container;
  }

  show(message, type = "info") {
    this.ensureContainer();

    const bgByType = {
      success: "bg-green-600",
      error: "bg-red-600",
      info: "bg-slate-700",
      warning: "bg-yellow-600",
    };

    const toast = document.createElement("div");
    toast.className = `transform transition-all duration-300 translate-y-4 opacity-0 ${
      bgByType[type] || bgByType.info
    } text-white shadow-lg rounded-md pointer-events-auto`;

    toast.innerHTML = `
      <div class="px-4 py-3 flex items-start gap-3">
        <div class="flex-1 text-sm">${this.escapeHtml(message)}</div>
        <button type="button" class="text-white/80 hover:text-white ml-2" aria-label="Close">&times;</button>
      </div>
    `;

    // Close button
    toast
      .querySelector("button")
      .addEventListener("click", () => this.dismiss(toast));

    // Insert at end (stack upwards visually)
    this.container.appendChild(toast);

    // Enter animation
    requestAnimationFrame(() => {
      toast.classList.remove("translate-y-4", "opacity-0");
      toast.classList.add("translate-y-0", "opacity-100");
    });

    // Auto-dismiss after 4s
    const timeoutId = setTimeout(() => this.dismiss(toast), 4000);
    toast.dataset.timeoutId = timeoutId;
  }

  dismiss(toast) {
    if (!toast) return;
    const timeoutId = toast.dataset.timeoutId;
    if (timeoutId) clearTimeout(timeoutId);
    toast.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => toast.remove(), 200);
  }

  escapeHtml(unsafe) {
    const div = document.createElement("div");
    div.textContent = unsafe;
    return div.innerHTML;
  }
}
