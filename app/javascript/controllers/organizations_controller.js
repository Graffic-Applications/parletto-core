import { Controller } from "@hotwired/stimulus";

export default class extends Controller {
  static targets = ["modal", "content"];

  async open() {
    try {
      const response = await fetch("/organizations", {
        headers: {
          Accept: "text/html",
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      if (response.ok) {
        const html = await response.text();
        this.contentTarget.innerHTML = html;
        this.modalTarget.classList.remove("hidden");
        this.modalTarget.classList.add("flex");
      } else {
        console.error("Failed to load organizations");
      }
    } catch (error) {
      console.error("Error loading organizations:", error);
    }
  }

  close() {
    this.modalTarget.classList.add("hidden");
    this.modalTarget.classList.remove("flex");
  }

  backdropClick(event) {
    if (event.target === this.modalTarget) {
      this.close();
    }
  }

  // Handle organization switching from within the modal
  async switchOrganization(event) {
    event.preventDefault();
    const url = event.currentTarget.dataset.url;

    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
            .content,
        },
      });

      if (response.ok) {
        // Close the modal and redirect to channels index to show the new organization's channels
        this.close();
        window.location.href = "/channels";
      } else {
        console.error("Failed to switch organization");
      }
    } catch (error) {
      console.error("Error switching organization:", error);
    }
  }

  // Handle organization switching from the sidebar
  async switchOrganizationFromSidebar(event) {
    event.preventDefault();
    const url = event.currentTarget.dataset.url;

    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
            .content,
        },
      });

      if (response.ok) {
        // Redirect to channels index to show the new organization's channels
        window.location.href = "/channels";
      } else {
        console.error("Failed to switch organization");
      }
    } catch (error) {
      console.error("Error switching organization:", error);
    }
  }

  // Handle creating new organization from within the modal
  async createOrganization(event) {
    event.preventDefault();
    const url = event.target.dataset.url;

    try {
      const response = await fetch(url, {
        headers: {
          Accept: "text/html",
          "X-Requested-With": "XMLHttpRequest",
        },
      });

      if (response.ok) {
        const html = await response.text();
        this.contentTarget.innerHTML = html;
      } else {
        console.error("Failed to load new organization form");
      }
    } catch (error) {
      console.error("Error loading new organization form:", error);
    }
  }

  // Handle cancel button - go back to index
  async cancel(event) {
    event.preventDefault();
    await this.open();
  }

  // Handle form submission for creating organizations
  async submitForm(event) {
    event.preventDefault();
    const form = event.target;
    const formData = new FormData(form);

    try {
      const response = await fetch(form.action, {
        method: "POST",
        body: formData,
        headers: {
          Accept: "text/html",
          "X-Requested-With": "XMLHttpRequest",
          "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
            .content,
        },
      });

      if (response.ok) {
        // Close the modal and reload the page to reflect the new organization
        this.close();
        window.location.reload();
      } else {
        // Show validation errors
        const html = await response.text();
        this.contentTarget.innerHTML = html;
      }
    } catch (error) {
      console.error("Error creating organization:", error);
    }
  }
}
