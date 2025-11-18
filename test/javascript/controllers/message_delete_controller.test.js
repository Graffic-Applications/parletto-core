import MessageDeleteController from "controllers/message_delete_controller";
import { getCSRFToken } from "utils/csrf_token";

// Create a mock controller that extends the real one for testing
class MockMessageDeleteController extends MessageDeleteController {
  constructor(element) {
    super();
    this._element = element;
    const messageId = element.getAttribute(
      "data-message-delete-message-id-value"
    );
    const channelId = element.getAttribute(
      "data-message-delete-channel-id-value"
    );
    this.messageIdValue = messageId ? Number(messageId) : null;
    this.channelIdValue = channelId ? Number(channelId) : null;
  }

  get element() {
    return this._element;
  }
}

describe("message_delete_controller", () => {
  let controller;
  let element;
  let mockEvent;

  beforeEach(() => {
    // Setup DOM structure
    document.body.innerHTML = `
      <div 
        data-controller="message-delete"
        data-message-delete-message-id-value="123"
        data-message-delete-channel-id-value="456"
      ></div>
      <meta name="csrf-token" content="test-csrf-token" />
    `;

    // Initialize window.messageDeleteControllers before creating controller
    window.messageDeleteControllers = {};

    element = document.querySelector('[data-controller="message-delete"]');
    controller = new MockMessageDeleteController(element);
    controller.connect();

    // Mock HTMLDialogElement methods (jsdom doesn't fully support them)
    const dialog = controller.dialog;
    if (dialog) {
      dialog.showModal = jest.fn();
      dialog.close = jest.fn();
    }

    // Create mock event
    mockEvent = {
      currentTarget: element,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
      target: element,
    };

    // Mock fetch globally
    global.fetch = jest.fn();

    // Mock window.alert
    global.alert = jest.fn();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    jest.clearAllMocks();
    delete window.messageDeleteControllers;
  });

  describe("connect", () => {
    test("should initialize controller and create dialog", () => {
      expect(controller.instanceId).toBeTruthy();
      // Verify controller is stored in global object
      expect(window.messageDeleteControllers[controller.instanceId]).toBeDefined();
      expect(window.messageDeleteControllers[controller.instanceId]).toEqual(
        controller
      );
      const dialog = controller.dialog;
      expect(dialog).toBeTruthy();
      expect(dialog.tagName).toBe("DIALOG");
    });

    test("should reuse existing dialog if already created", () => {
      const firstController = new MockMessageDeleteController(element);
      firstController.connect();
      const firstDialog = firstController.dialog;

      const secondElement = document.createElement("div");
      secondElement.setAttribute("data-controller", "message-delete");
      secondElement.setAttribute(
        "data-message-delete-message-id-value",
        "789"
      );
      secondElement.setAttribute(
        "data-message-delete-channel-id-value",
        "456"
      );
      document.body.appendChild(secondElement);

      const secondController = new MockMessageDeleteController(secondElement);
      secondController.connect();

      // Both should reference the same dialog
      expect(secondController.dialog).toBe(firstDialog);
    });
  });

  describe("disconnect", () => {
    test("should clean up global reference", () => {
      const instanceId = controller.instanceId;
      expect(window.messageDeleteControllers[instanceId]).toBeDefined();
      expect(window.messageDeleteControllers[instanceId]).toEqual(controller);

      controller.disconnect();

      expect(window.messageDeleteControllers[instanceId]).toBeUndefined();
      expect(controller.instanceId).toBeTruthy(); // instanceId should still exist
    });
  });

  describe("delete", () => {
    test("should store message and channel IDs on dialog", () => {
      const dialog = controller.dialog;
      controller.delete(mockEvent);

      expect(mockEvent.preventDefault).toHaveBeenCalled();
      expect(mockEvent.stopPropagation).toHaveBeenCalled();
      expect(dialog.dataset.messageId).toBe("123");
      expect(dialog.dataset.channelId).toBe("456");
      expect(dialog.dataset.controllerInstance).toBe(controller.instanceId);
    });

    test("should open the dialog", () => {
      const dialog = controller.dialog;
      const showModalSpy = jest.spyOn(dialog, "showModal");
      controller.delete(mockEvent);

      expect(showModalSpy).toHaveBeenCalled();
    });
  });

  describe("openModal", () => {
    test("should show the dialog", () => {
      const dialog = controller.dialog;
      const showModalSpy = jest.spyOn(dialog, "showModal");
      controller.openModal();

      expect(showModalSpy).toHaveBeenCalled();
    });

    test("should handle missing dialog gracefully", () => {
      // Remove dialog from DOM and clear reference
      const dialog = controller.dialog;
      if (dialog && dialog.parentNode) {
        dialog.parentNode.removeChild(dialog);
      }
      controller._dialogElement = null;
      const consoleErrorSpy = jest
        .spyOn(console, "error")
        .mockImplementation(() => {});

      controller.openModal();

      expect(consoleErrorSpy).toHaveBeenCalledWith("Dialog not found");
      consoleErrorSpy.mockRestore();
    });

    test("should prevent default if event provided", () => {
      const event = { preventDefault: jest.fn() };
      controller.openModal(event);

      expect(event.preventDefault).toHaveBeenCalled();
    });
  });

  describe("closeModal", () => {
    test("should close the dialog", () => {
      const dialog = controller.dialog;
      controller.openModal();
      const closeSpy = jest.spyOn(dialog, "close");
      controller.closeModal();

      expect(closeSpy).toHaveBeenCalled();
    });

    test("should prevent default if event provided", () => {
      const event = { preventDefault: jest.fn() };
      controller.closeModal(event);

      expect(event.preventDefault).toHaveBeenCalled();
    });
  });

  describe("confirmDelete", () => {
    test("should delete message successfully", async () => {
      // Setup: create a message element in the DOM
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      // Mock successful response
      const updatedHtml =
        '<div data-message-id="123">This message was deleted</div>';
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          html: updatedHtml,
        }),
      });

      const confirmButton = controller.confirmButtonTarget;
      const originalText = confirmButton.textContent;

      await controller.confirmDelete(mockEvent);

      // Wait for async operation
      await new Promise((resolve) => setTimeout(resolve, 0));

      // Verify fetch was called correctly
      expect(global.fetch).toHaveBeenCalledWith(
        "/channels/456/messages/123",
        {
          method: "DELETE",
          headers: {
            "X-CSRF-Token": getCSRFToken(),
            Accept: "application/json",
            "X-Requested-With": "XMLHttpRequest",
          },
        }
      );

      // Verify message was updated
      const updatedMessage = document.querySelector('[data-message-id="123"]');
      expect(updatedMessage).toBeTruthy();
      expect(updatedMessage.textContent).toContain("This message was deleted");
    });

    test("should handle delete failure with errors", async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: false,
          errors: ["Permission denied", "Cannot delete this message"],
        }),
      });

      const confirmButton = controller.confirmButtonTarget;
      const originalText = confirmButton.textContent;

      await controller.confirmDelete(mockEvent);

      // Verify error was shown
      expect(global.alert).toHaveBeenCalledWith(
        "Permission denied, Cannot delete this message"
      );

      // Verify button was reset
      expect(confirmButton.textContent).toBe(originalText);
      expect(confirmButton.disabled).toBe(false);
    });

    test("should handle HTTP error status", async () => {
      global.fetch.mockResolvedValueOnce({
        ok: false,
        status: 403,
      });

      const confirmButton = controller.confirmButtonTarget;
      const originalText = confirmButton.textContent;

      await controller.confirmDelete(mockEvent);

      // Verify error was shown
      expect(global.alert).toHaveBeenCalledWith(
        "Failed to delete message. Please try again."
      );

      // Verify button was reset
      expect(confirmButton.textContent).toBe(originalText);
      expect(confirmButton.disabled).toBe(false);
    });

    test("should handle network errors", async () => {
      global.fetch.mockRejectedValueOnce(new Error("Network error"));

      const confirmButton = controller.confirmButtonTarget;
      const originalText = confirmButton.textContent;

      await controller.confirmDelete(mockEvent);

      // Verify error was shown
      expect(global.alert).toHaveBeenCalledWith(
        "Failed to delete message. Please try again."
      );

      // Verify button was reset
      expect(confirmButton.textContent).toBe(originalText);
      expect(confirmButton.disabled).toBe(false);
    });

    test("should use dialog dataset values if controller values are missing", async () => {
      // Clear controller values
      controller.messageIdValue = null;
      controller.channelIdValue = null;

      // Set dialog dataset values
      controller.dialog.dataset.messageId = "999";
      controller.dialog.dataset.channelId = "888";

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ success: true, html: "" }),
      });

      await controller.confirmDelete(mockEvent);

      expect(global.fetch).toHaveBeenCalledWith(
        "/channels/888/messages/999",
        expect.any(Object)
      );
    });

    test("should not update message if html is not provided", async () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          // No html field
        }),
      });

      await controller.confirmDelete(mockEvent);

      // Message should remain unchanged
      const message = document.querySelector('[data-message-id="123"]');
      expect(message.textContent).toContain("Original message");
    });
  });

  describe("updateMessageFromHtml", () => {
    test("should update message element with new HTML", () => {
      // Setup: create a message element in the DOM
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      const newHtml =
        '<div data-message-id="123"><div>Updated message</div></div>';

      controller.updateMessageFromHtml(newHtml);

      const updatedMessage = document.querySelector('[data-message-id="123"]');
      expect(updatedMessage).toBeTruthy();
      expect(updatedMessage.textContent).toContain("Updated message");
    });

    test("should not update if message ID doesn't match", () => {
      const messageElement = document.createElement("div");
      messageElement.setAttribute("data-message-id", "123");
      messageElement.innerHTML = "<div>Original message</div>";
      document.body.appendChild(messageElement);

      const newHtml =
        '<div data-message-id="999"><div>Different message</div></div>';

      controller.updateMessageFromHtml(newHtml);

      const message = document.querySelector('[data-message-id="123"]');
      expect(message.textContent).toContain("Original message");
    });

    test("should not update if message element not found in DOM", () => {
      const newHtml =
        '<div data-message-id="999"><div>New message</div></div>';

      // Should not throw error
      expect(() => {
        controller.updateMessageFromHtml(newHtml);
      }).not.toThrow();
    });
  });

  describe("updateMessage", () => {
    test("should call updateMessageFromHtml", () => {
      const updateSpy = jest.spyOn(controller, "updateMessageFromHtml");
      const html = '<div data-message-id="123">Test</div>';

      controller.updateMessage(html);

      expect(updateSpy).toHaveBeenCalledWith(html);
    });
  });

  describe("dialog creation", () => {
    test("should create dialog with correct structure", () => {
      const dialog = controller.dialog;

      expect(dialog).toBeTruthy();
      expect(dialog.tagName).toBe("DIALOG");
      expect(dialog.dataset.messageDeleteTarget).toBe("dialog");

      // Check for close button
      const closeButton = dialog.querySelector("button");
      expect(closeButton).toBeTruthy();

      // Check for confirm button
      const confirmButton = dialog.querySelector(
        '[data-message-delete-target="confirmButton"]'
      );
      expect(confirmButton).toBeTruthy();
      expect(confirmButton.textContent).toBe("Delete Message");
    });

    test("should handle close button click", () => {
      // First, we need to set up the dialog with controller instance
      controller.delete(mockEvent);
      
      const dialog = controller.dialog;
      // Close button is the first button (X icon)
      const buttons = dialog.querySelectorAll("button");
      const closeButton = buttons[0]; // First button is the X close button
      const closeSpy = jest.spyOn(controller, "closeModal");

      // Simulate click event - the handler uses e.target.closest("dialog")
      const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
      Object.defineProperty(clickEvent, "target", { value: closeButton, writable: false });
      closeButton.dispatchEvent(clickEvent);

      expect(closeSpy).toHaveBeenCalled();
    });

    test("should handle cancel button click", () => {
      const dialog = controller.dialog;
      const cancelButton = Array.from(dialog.querySelectorAll("button")).find(
        (btn) => btn.textContent === "Cancel"
      );
      expect(cancelButton).toBeTruthy();
      const closeSpy = jest.spyOn(controller, "closeModal");

      // Simulate click event - cancel button uses controllerRef directly
      const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
      cancelButton.dispatchEvent(clickEvent);

      expect(closeSpy).toHaveBeenCalled();
    });

    test("should handle confirm button click", () => {
      // First, we need to set up the dialog with controller instance
      controller.delete(mockEvent);
      
      const dialog = controller.dialog;
      const confirmButton = dialog.querySelector(
        '[data-message-delete-target="confirmButton"]'
      );
      expect(confirmButton).toBeTruthy();
      const confirmSpy = jest.spyOn(controller, "confirmDelete");

      // Simulate click event - the handler uses e.target.closest("dialog")
      const clickEvent = new MouseEvent("click", { bubbles: true, cancelable: true });
      Object.defineProperty(clickEvent, "target", { value: confirmButton, writable: false });
      confirmButton.dispatchEvent(clickEvent);

      expect(confirmSpy).toHaveBeenCalled();
    });
  });
});

