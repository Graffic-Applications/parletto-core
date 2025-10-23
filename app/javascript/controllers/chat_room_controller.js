import { Controller } from "@hotwired/stimulus";
import { createConsumer } from "actioncable";

export default class extends Controller {
  static targets = ["messages", "form", "content"];
  static values = { chatRoomId: Number };

  connect() {
    console.log("Connecting to WebSocket for chat room:", this.chatRoomIdValue);
    this.consumer = createConsumer();
    this.subscription = this.consumer.subscriptions.create(
      {
        channel: "ChatRoomChannel",
        chat_room_id: this.chatRoomIdValue,
      },
      {
        connected: () => {
          console.log("WebSocket connected successfully");
        },
        disconnected: () => {
          console.log("WebSocket disconnected");
        },
        rejected: () => {
          console.log("WebSocket connection rejected");
        },
        received: (data) => {
          console.log("Received WebSocket message:", data);
          this.handleMessage(data);
        },
      }
    );
  }

  disconnect() {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
    if (this.consumer) {
      this.consumer.disconnect();
    }
  }

  handleMessage(data) {
    // Add the new message to the messages container
    const messageElement = document.createElement("div");
    messageElement.innerHTML = data.message;

    // Find the messages container and add the new message
    const messagesContainer =
      this.messagesTarget.querySelector(".space-y-4") || this.messagesTarget;
    messagesContainer.appendChild(messageElement.firstElementChild);

    // Scroll to the bottom of the messages
    this.scrollToBottom();
  }

  scrollToBottom() {
    this.messagesTarget.scrollTop = this.messagesTarget.scrollHeight;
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
