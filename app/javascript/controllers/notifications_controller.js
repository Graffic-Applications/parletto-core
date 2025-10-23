import { Controller } from "@hotwired/stimulus";
import { createConsumer } from "actioncable";

export default class extends Controller {
  static targets = ["unreadBadge"];
  static values = { userId: Number };

  connect() {
    console.log(
      "Connecting to Notifications WebSocket for user:",
      this.userIdValue
    );
    this.consumer = createConsumer();
    this.subscription = this.consumer.subscriptions.create(
      {
        channel: "NotificationsChannel",
      },
      {
        connected: () => {
          console.log("Notifications WebSocket connected successfully");
        },
        disconnected: () => {
          console.log("Notifications WebSocket disconnected");
        },
        rejected: () => {
          console.log("Notifications WebSocket connection rejected");
        },
        received: (data) => {
          console.log("Received notification:", data);
          this.handleNotification(data);
        },
      }
    );

    // Initialize unread counts state
    this.unreadCounts = {};
  }

  disconnect() {
    if (this.subscription) {
      this.subscription.unsubscribe();
    }
    if (this.consumer) {
      this.consumer.disconnect();
    }
  }

  handleNotification(data) {
    switch (data.type) {
      case "new_message":
        this.handleNewMessage(data);
        break;
      case "own_message":
        this.handleOwnMessage(data);
        break;
      case "new_room":
        this.handleNewRoom(data);
        break;
      case "unread_counts":
        this.handleUnreadCounts(data);
        break;
      default:
        console.log("Unknown notification type:", data.type);
    }
  }

  handleNewMessage(data) {
    // Check if this message is for the current room
    const currentRoomId = this.getCurrentRoomId();

    if (currentRoomId && currentRoomId.toString() === data.room_id.toString()) {
      // Display the message in the current room
      this.displayMessageInCurrentRoom(data);
    } else {
      // Increment unread count for other rooms
      const roomId = data.room_id;
      this.unreadCounts[roomId] = (this.unreadCounts[roomId] || 0) + 1;

      // Update the badge for this room
      this.updateUnreadBadge(roomId, this.unreadCounts[roomId]);

      // Show a subtle notification (optional)
      this.showMessageNotification(data);
    }
  }

  handleOwnMessage(data) {
    console.log("Handling own message:", data);
    // This is the sender's own message - always display it in the current room
    // and don't increment unread counts
    this.displayMessageInCurrentRoom(data);
  }

  handleNewRoom(data) {
    // Add new room to sidebar (if not already present)
    this.addRoomToSidebar(data);
  }

  handleUnreadCounts(data) {
    // Initialize unread counts from server
    this.unreadCounts = data.counts;

    // Update all badges
    Object.entries(this.unreadCounts).forEach(([roomId, count]) => {
      this.updateUnreadBadge(roomId, count);
    });
  }

  updateUnreadBadge(roomId, count) {
    // Find the badge element for this room
    const badge = this.unreadBadgeTargets.find(
      (badge) => badge.dataset.roomId === roomId.toString()
    );

    if (badge) {
      if (count > 0) {
        badge.textContent = count > 99 ? "99+" : count.toString();
        badge.classList.remove("hidden");
      } else {
        badge.classList.add("hidden");
      }
    }
  }

  showMessageNotification(data) {
    // Optional: Show a toast notification for new messages
    // This could be enhanced with a proper notification system
    console.log(`New message in #${data.room_name}: ${data.message_preview}`);
  }

  addRoomToSidebar(data) {
    // Add new room to sidebar dynamically
    // This would require updating the DOM to add the new room
    console.log(`New room created: #${data.room_name}`);
  }

  markAsRead(roomId) {
    // Send mark-as-read event to server
    if (this.subscription) {
      this.subscription.perform("mark_as_read", { room_id: roomId });
    }

    // Reset unread count for this room
    this.unreadCounts[roomId] = 0;
    this.updateUnreadBadge(roomId, 0);
  }

  getCurrentRoomId() {
    // Try to find the current room ID from the chat room controller
    const chatRoomElement = document.querySelector(
      '[data-controller*="chat-room"]'
    );
    console.log("Chat room element found:", chatRoomElement);

    if (chatRoomElement) {
      const chatRoomController =
        this.application.getControllerForElementAndIdentifier(
          chatRoomElement,
          "chat-room"
        );
      console.log("Chat room controller found:", chatRoomController);
      if (chatRoomController && chatRoomController.chatRoomIdValue) {
        console.log(
          "Current room ID from controller:",
          chatRoomController.chatRoomIdValue
        );
        return chatRoomController.chatRoomIdValue;
      }
    }

    // Fallback: try to extract from URL
    const pathMatch = window.location.pathname.match(/\/chat_rooms\/(\d+)/);
    const roomId = pathMatch ? parseInt(pathMatch[1]) : null;
    console.log("Current room ID from URL:", roomId);
    return roomId;
  }

  displayMessageInCurrentRoom(data) {
    console.log("Displaying message in current room:", data);
    // Find the chat room controller and use its methods to display the message
    const chatRoomElement = document.querySelector(
      '[data-controller*="chat-room"]'
    );
    console.log("Chat room element for display:", chatRoomElement);

    const chatRoomController = chatRoomElement
      ? this.application.getControllerForElementAndIdentifier(
          chatRoomElement,
          "chat-room"
        )
      : null;

    console.log("Chat room controller for display:", chatRoomController);
    if (chatRoomController) {
      // Use the server-rendered HTML if available, otherwise fall back to client rendering
      const messageHtml = data.message_html || this.renderMessage(data);
      console.log("Message HTML:", messageHtml);

      // Call the chat room controller's message handling methods
      chatRoomController.removeNoMessagesPlaceholder();

      // Add the new message to the messages container
      const messageElement = document.createElement("div");
      messageElement.innerHTML = messageHtml;

      // Find the messages container and add the new message
      const messagesContainer =
        chatRoomController.messagesTarget.querySelector(".space-y-4");
      console.log("Messages container found:", messagesContainer);
      if (messagesContainer) {
        messagesContainer.appendChild(messageElement.firstElementChild);
        chatRoomController.scrollToBottom();
        console.log("Message added to container");
      } else {
        console.error("Messages container not found!");
      }
    } else {
      console.error("Chat room controller not found!");
    }
  }

  renderMessage(data) {
    // Create a simple message HTML structure
    // This should match the format expected by the message partial
    return `
      <div class="flex items-start space-x-3 p-4 hover:bg-gray-50">
        <div class="flex-shrink-0">
          <div class="w-8 h-8 bg-purple-500 rounded-full flex items-center justify-center text-white text-sm font-medium">
            ${data.sender_name.charAt(0).toUpperCase()}
          </div>
        </div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center space-x-2">
            <p class="text-sm font-medium text-gray-900">${data.sender_name}</p>
            <p class="text-xs text-gray-500">${new Date(
              data.timestamp
            ).toLocaleTimeString()}</p>
          </div>
          <p class="text-sm text-gray-800 mt-1">${data.message_preview}</p>
        </div>
      </div>
    `;
  }
}
