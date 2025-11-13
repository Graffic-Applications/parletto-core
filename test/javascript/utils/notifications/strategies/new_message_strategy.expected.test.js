/**
 * Expected behavior tests for message ordering
 *
 * These tests document what the CORRECT behavior should be.
 * They will fail with the current implementation, helping to identify
 * exactly what needs to be fixed.
 *
 * Once the ordering logic is implemented, these tests should pass.
 */

import { NewMessageStrategy } from "utils/notifications/strategies/new_message_strategy";
import {
  createMockMessageElement,
  createMockMessagesContainer,
  createMockMessagesTarget,
  createMockMessageListController,
  createMockChannelController,
  createMockApplication,
  getMessageIdsInOrder,
  createNotificationData,
} from "../../../helpers/mock_dom";

describe("NewMessageStrategy - Expected Correct Behavior", () => {
  let strategy;
  let application;
  let messageListController;
  let channelController;
  let messagesContainer;
  let messagesTarget;
  let mockSubscription;

  beforeEach(() => {
    document.body.innerHTML = "";

    mockSubscription = {
      perform: jest.fn(),
    };

    messagesContainer = createMockMessagesContainer();
    messagesTarget = createMockMessagesTarget(messagesContainer);
    messageListController = createMockMessageListController(messagesTarget);
    channelController = createMockChannelController();
    application = createMockApplication(
      messageListController,
      channelController
    );

    document.body.appendChild(messagesTarget);
    document.querySelector('[data-controller="message-list"]')?.remove();
    const messageListElement = document.createElement("div");
    messageListElement.setAttribute("data-controller", "message-list");
    document.body.appendChild(messageListElement);

    document.querySelector('[data-controller="channel"]')?.remove();
    const channelElement = document.createElement("div");
    channelElement.setAttribute("data-controller", "channel");
    document.body.appendChild(channelElement);

    strategy = new NewMessageStrategy({
      application,
      subscription: mockSubscription,
      unreadCounts: {},
    });
  });

  afterEach(() => {
    document.body.innerHTML = "";
  });

  describe("Expected: Messages should be inserted in chronological order", () => {
    test("EXPECTED: Message with earlier timestamp should be inserted before later messages", () => {
      // Setup: messages 1, 3, 4 exist (missing 2)
      const baseTime = new Date("2024-01-01T10:00:00Z");
      messagesContainer.appendChild(
        createMockMessageElement(1, new Date(baseTime.getTime() + 1000))
      );
      messagesContainer.appendChild(
        createMockMessageElement(3, new Date(baseTime.getTime() + 3000))
      );
      messagesContainer.appendChild(
        createMockMessageElement(4, new Date(baseTime.getTime() + 4000))
      );

      // Receive message 2 with timestamp between 1 and 3
      const message2Time = new Date(baseTime.getTime() + 2000);
      const message2Html = createMockMessageElement(2, message2Time).outerHTML;
      const notification = createNotificationData({
        messageId: 2,
        timestamp: message2Time,
        messageHtml: message2Html,
      });

      jest
        .spyOn(strategy, "shouldProcessForCurrentChannel")
        .mockReturnValue(true);
      strategy.displayMessageInCurrentChannel(notification);

      // EXPECTED: Message 2 should be between 1 and 3
      const messageIds = getMessageIdsInOrder(messagesContainer);

      // This test will FAIL with current implementation
      // It documents what the correct behavior should be
      expect(messageIds).toEqual([1, 2, 3, 4]);
    });

    test("EXPECTED: Message with much earlier timestamp should be inserted at beginning", () => {
      const baseTime = new Date("2024-01-01T10:00:00Z");
      messagesContainer.appendChild(
        createMockMessageElement(5, new Date(baseTime.getTime() + 5000))
      );
      messagesContainer.appendChild(
        createMockMessageElement(6, new Date(baseTime.getTime() + 6000))
      );

      // Receive message 1 with much earlier timestamp
      const message1Time = new Date(baseTime.getTime() + 1000);
      const message1Html = createMockMessageElement(1, message1Time).outerHTML;
      const notification = createNotificationData({
        messageId: 1,
        timestamp: message1Time,
        messageHtml: message1Html,
      });

      jest
        .spyOn(strategy, "shouldProcessForCurrentChannel")
        .mockReturnValue(true);
      strategy.displayMessageInCurrentChannel(notification);

      // EXPECTED: Message 1 should be at the beginning
      const messageIds = getMessageIdsInOrder(messagesContainer);

      // This test will FAIL with current implementation
      expect(messageIds).toEqual([1, 5, 6]);
    });

    test("EXPECTED: Multiple out-of-order messages should all be inserted correctly", () => {
      const baseTime = new Date("2024-01-01T10:00:00Z");
      messagesContainer.appendChild(
        createMockMessageElement(1, new Date(baseTime.getTime() + 1000))
      );
      messagesContainer.appendChild(
        createMockMessageElement(5, new Date(baseTime.getTime() + 5000))
      );

      // Receive messages 3, 2, 4 out of order
      const messages = [
        { id: 3, time: baseTime.getTime() + 3000 },
        { id: 2, time: baseTime.getTime() + 2000 },
        { id: 4, time: baseTime.getTime() + 4000 },
      ];

      messages.forEach(({ id, time }) => {
        const messageTime = new Date(time);
        const messageHtml = createMockMessageElement(id, messageTime).outerHTML;
        const notification = createNotificationData({
          messageId: id,
          timestamp: messageTime,
          messageHtml: messageHtml,
        });

        jest
          .spyOn(strategy, "shouldProcessForCurrentChannel")
          .mockReturnValue(true);
        strategy.displayMessageInCurrentChannel(notification);
      });

      // EXPECTED: All messages should be in chronological order
      const messageIds = getMessageIdsInOrder(messagesContainer);

      // This test will FAIL with current implementation
      expect(messageIds).toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe("Expected: Ordering should use timestamp from notification data", () => {
    test("EXPECTED: Should compare timestamps from notification data, not just append", () => {
      // The notification data includes a timestamp field
      // The implementation should use this to determine insertion position
      const baseTime = new Date("2024-01-01T10:00:00Z");
      messagesContainer.appendChild(
        createMockMessageElement(1, new Date(baseTime.getTime() + 1000))
      );
      messagesContainer.appendChild(
        createMockMessageElement(4, new Date(baseTime.getTime() + 4000))
      );

      // Message 2 arrives with timestamp between 1 and 4
      const message2Time = new Date(baseTime.getTime() + 2000);
      const notification = createNotificationData({
        messageId: 2,
        timestamp: message2Time, // This timestamp should be used for ordering
        messageHtml: createMockMessageElement(2, message2Time).outerHTML,
      });

      jest
        .spyOn(strategy, "shouldProcessForCurrentChannel")
        .mockReturnValue(true);
      strategy.displayMessageInCurrentChannel(notification);

      // EXPECTED: Should use timestamp from notification to insert in correct position
      const messageIds = getMessageIdsInOrder(messagesContainer);

      // This test will FAIL with current implementation
      expect(messageIds).toEqual([1, 2, 4]);
    });
  });
});
