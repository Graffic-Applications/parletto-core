import { Controller } from "@hotwired/stimulus";
import { createConsumer } from "actioncable";

export default class extends Controller {
  static targets = ["messages", "form", "content"];
  static values = { chatRoomId: Number };

  connect() {
    console.log(
      "=== CHAT ROOM CONTROLLER CONNECT ===",
      "Room ID:",
      this.chatRoomIdValue,
      "Messages target:",
      this.messagesTarget
    );
  }

  disconnect() {
    // No cleanup needed
  }

  scrollToBottom() {
    this.messagesTarget.scrollTop = this.messagesTarget.scrollHeight;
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

  clearForm() {
    if (this.hasContentTarget) {
      this.contentTarget.value = "";
    }
  }

  // Handle form submission with AJAX for better UX
  submitForm(event) {
    event.preventDefault();

    const form = event.target;
    const formData = new FormData(form);
    const content = formData.get("message[content]");

    if (!content.trim()) return;

    console.log("Submitting form to:", form.action);
    console.log("Form data:", content);

    // Remove the "No messages yet" placeholder if it exists (for first message)
    this.removeNoMessagesPlaceholder();

    // Clear the form immediately for better UX
    this.clearForm();

    fetch(form.action, {
      method: "POST",
      body: formData,
      headers: {
        "X-CSRF-Token": document.querySelector('meta[name="csrf-token"]')
          .content,
      },
    })
      .then((response) => {
        console.log("Response status:", response.status);
        return response.json();
      })
      .then((data) => {
        console.log("Response data:", data);
        if (!data.success) {
          console.error("Failed to send message:", data.errors);
        }
      })
      .catch((error) => {
        console.error("Error sending message:", error);
      });
  }
}
