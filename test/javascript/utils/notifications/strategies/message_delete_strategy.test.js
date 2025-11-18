import { MessageDeleteStrategy } from "utils/notifications/strategies/message_delete_strategy";
import {
  createMockApplication,
  createMockChannelController,
} from "../../../helpers/mock_dom";

describe("MessageDeleteStrategy", () => {
  let strategy;
  let application;
  let channelController;
  let mockSubscription;

  beforeEach(() => {
    // Reset DOM
    document.body.innerHTML = "";

    // Create mock subscription
    mockSubscription = {
      perform: jest.fn(),
    };

    // Create mock controllers and application
    channelController = createMockChannelController();
    application = createMockApplication(null, channelController);

    // Add channel controller element to DOM so getCurrentChannelId can find it
    const channelElement = document.createElement("div");
    channelElement.setAttribute("data-controller", "channel");
    document.body.appendChild(channelElement);

    // Create strategy instance
    strategy = new MessageDeleteStrategy({
      application,
      subscription: mockSubscription,
    });
  });

  afterEach(() => {
    document.body.innerHTML = "";
    jest.clearAllMocks();
  });

  describe("handle", () => {
    test("should update message display when in same channel", () => {
      // Setup: create message element in DOM
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      // Mock getCurrentChannelId to return matching channel (via channelController)
      channelController.channelIdValue = 1;

      const updatedHtml =
        '<div data-message-id="123">This message was deleted</div>';
      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: updatedHtml,
      };

      strategy.handle(notificationData);

      // Verify message was updated - the handle method calls updateMessageDisplay
      // After outerHTML replacement, we need to query again
      const updatedMessage = document.querySelector('[data-message-id="123"]');
      expect(updatedMessage).toBeTruthy();
      // The outerHTML replacement should update the content
      expect(updatedMessage.textContent).toContain("This message was deleted");
    });

    test("should not update message display when in different channel", () => {
      // Setup: create message element in DOM
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      // Mock getCurrentChannelId to return different channel
      channelController.channelIdValue = 2; // Different channel

      const updatedHtml =
        '<div data-message-id="123">This message was deleted</div>';
      const notificationData = {
        channel_id: 1, // Different from current channel (2)
        message_id: 123,
        message_html: updatedHtml,
      };

      strategy.handle(notificationData);

      // Verify message was NOT updated
      const message = document.querySelector('[data-message-id="123"]');
      expect(message.textContent).toContain("Original message");
    });

    test("should not update if message not in current view", () => {
      // No message element in DOM
      channelController.channelIdValue = 1;

      const updatedHtml =
        '<div data-message-id="123">This message was deleted</div>';
      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: updatedHtml,
      };

      // Should not throw error
      expect(() => {
        strategy.handle(notificationData);
      }).not.toThrow();

      // Verify no message element was created
      const message = document.querySelector('[data-message-id="123"]');
      expect(message).toBeNull();
    });

    test("should update multiple instances of same message", () => {
      // Setup: create multiple message elements with same ID (e.g., in main channel and thread panel)
      const message1 = document.createElement("div");
      message1.setAttribute("data-message-id", "123");
      message1.innerHTML = "<div>Original message 1</div>";
      document.body.appendChild(message1);

      const message2 = document.createElement("div");
      message2.setAttribute("data-message-id", "123");
      message2.innerHTML = "<div>Original message 2</div>";
      document.body.appendChild(message2);

      channelController.channelIdValue = 1;

      const updatedHtml =
        '<div data-message-id="123">This message was deleted</div>';
      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: updatedHtml,
      };

      strategy.handle(notificationData);

      // Verify both instances were updated
      // After outerHTML replacement, we need to query again
      const messages = document.querySelectorAll('[data-message-id="123"]');
      expect(messages.length).toBe(2);
      messages.forEach((msg) => {
        expect(msg.textContent).toContain("This message was deleted");
      });
    });

    test("should handle missing message_html gracefully", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      channelController.channelIdValue = 1;

      const notificationData = {
        channel_id: 1,
        message_id: 123,
        // No message_html
      };

      // Should not throw error
      expect(() => {
        strategy.handle(notificationData);
      }).not.toThrow();
    });

    test("should handle invalid HTML gracefully", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      channelController.channelIdValue = 1;

      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: "<invalid>html</invalid>",
      };

      // Should not throw error
      expect(() => {
        strategy.handle(notificationData);
      }).not.toThrow();
    });

    test("should handle HTML with mismatched message ID", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      channelController.channelIdValue = 1;

      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: '<div data-message-id="999">Different message</div>',
      };

      strategy.handle(notificationData);

      // Message should not be updated (ID mismatch)
      const message = document.querySelector('[data-message-id="123"]');
      expect(message.textContent).toContain("Original message");
    });
  });

  describe("updateMessageDisplay", () => {
    test("should update single message element", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original</div>";
      document.body.appendChild(messageElement);

      const updatedHtml =
        '<div data-message-id="123"><div>Updated</div></div>';

      strategy.updateMessageDisplay(123, updatedHtml);

      const updated = document.querySelector('[data-message-id="123"]');
      expect(updated.textContent).toContain("Updated");
    });

    test("should update multiple message elements with same ID", () => {
      const message1 = document.createElement("div");
      message1.setAttribute("data-message-id", "123");
      message1.innerHTML = "<div>Original 1</div>";
      document.body.appendChild(message1);

      const message2 = document.createElement("div");
      message2.setAttribute("data-message-id", "123");
      message2.innerHTML = "<div>Original 2</div>";
      document.body.appendChild(message2);

      const updatedHtml =
        '<div data-message-id="123"><div>Updated</div></div>';

      strategy.updateMessageDisplay(123, updatedHtml);

      const messages = document.querySelectorAll('[data-message-id="123"]');
      expect(messages.length).toBe(2);
      messages.forEach((msg) => {
        expect(msg.textContent).toContain("Updated");
      });
    });

    test("should not update if message not found", () => {
      // No message in DOM
      const updatedHtml =
        '<div data-message-id="123"><div>Updated</div></div>';

      strategy.updateMessageDisplay(123, updatedHtml);

      const message = document.querySelector('[data-message-id="123"]');
      expect(message).toBeNull();
    });

    test("should not update if HTML doesn't contain matching message ID", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original</div>";
      document.body.appendChild(messageElement);

      const updatedHtml =
        '<div data-message-id="999"><div>Different</div></div>';

      strategy.updateMessageDisplay(123, updatedHtml);

      const message = document.querySelector('[data-message-id="123"]');
      expect(message.textContent).toContain("Original");
    });

    test("should handle empty HTML string", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original</div>";
      document.body.appendChild(messageElement);

      strategy.updateMessageDisplay(123, "");

      // Should not throw error
      const message = document.querySelector('[data-message-id="123"]');
      expect(message).toBeTruthy();
    });

    test("should handle malformed HTML", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original</div>";
      document.body.appendChild(messageElement);

      // Should not throw error
      expect(() => {
        strategy.updateMessageDisplay(123, "<unclosed>tag");
      }).not.toThrow();
    });
  });

  describe("channel matching", () => {
    test("should check channel ID before updating", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      document.body.appendChild(messageElement);

      channelController.channelIdValue = 1;

      const notificationData = {
        channel_id: 1,
        message_id: 123,
        message_html: '<div data-message-id="123">Updated</div>',
      };

      strategy.handle(notificationData);

      // Message should be updated when channel matches
      const message = document.querySelector('[data-message-id="123"]');
      expect(message).toBeTruthy();
      expect(message.textContent).toContain("Updated");
    });

    test("should handle string channel IDs", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      document.body.appendChild(messageElement);

      channelController.channelIdValue = 1; // Number

      const notificationData = {
        channel_id: "1", // String ID - should still match
        message_id: 123,
        message_html: '<div data-message-id="123">Updated</div>',
      };

      strategy.handle(notificationData);

      // Should match because toString() comparison is used
      const message = document.querySelector('[data-message-id="123"]');
      expect(message).toBeTruthy();
      expect(message.textContent).toContain("Updated");
    });
  });
});

