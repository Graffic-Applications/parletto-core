import UserPopoverController from "controllers/user_popover_controller";

// Create a mock controller that extends the real one for testing
class MockUserPopoverController extends UserPopoverController {
  constructor(element) {
    super();
    // Create a mock element with data attributes
    this._element = element;
    // Manually set up values from data attributes
    this.userNameValue = element.getAttribute(
      "data-user-popover-user-name-value"
    );
    this.userPhotoUrlValue = element.getAttribute(
      "data-user-popover-user-photo-url-value"
    );
    this.userDescriptionValue = element.getAttribute(
      "data-user-popover-user-description-value"
    );
    const userId = element.getAttribute("data-user-popover-user-id-value");
    this.userIdValue = userId ? Number(userId) : null;
    const currentUserId = element.getAttribute(
      "data-user-popover-current-user-id-value"
    );
    this.currentUserIdValue = currentUserId ? Number(currentUserId) : null;
    this.positionValue =
      element.getAttribute("data-user-popover-position-value") || "right";
  }

  get element() {
    return this._element;
  }
}

describe("user_popover_controller", () => {
  let controller;
  let element;
  let mockEvent;

  beforeEach(() => {
    // Setup DOM structure
    document.body.innerHTML = `
      <div 
        data-controller="user-popover"
        data-user-popover-user-name-value="John Doe"
        data-user-popover-user-photo-url-value="https://example.com/photo.jpg"
        data-user-popover-user-description-value="Test description"
        data-user-popover-user-id-value="2"
        data-user-popover-current-user-id-value="1"
        data-user-popover-position-value="right"
      ></div>
      <meta name="csrf-token" content="test-csrf-token" />
    `;

    element = document.querySelector('[data-controller="user-popover"]');
    controller = new MockUserPopoverController(element);
    controller.connect();

    // Create mock event
    mockEvent = {
      currentTarget: element,
      preventDefault: jest.fn(),
      stopPropagation: jest.fn(),
    };

    // Mock fetch globally
    global.fetch = jest.fn();

    // Mock window.location
    delete window.location;
    window.location = { href: "" };

    // Mock window.alert
    global.alert = jest.fn();
  });

  afterEach(() => {
    document.body.innerHTML = "";
    jest.clearAllMocks();
  });

  describe("connect", () => {
    test("should initialize controller state", () => {
      expect(controller.popover).toBeNull();
      expect(controller.isVisible).toBe(false);
      expect(controller.hideTimeout).toBeNull();
    });
  });

  describe("show", () => {
    test("should create and show popover on mouseenter", () => {
      controller.show(mockEvent);

      expect(controller.isVisible).toBe(true);
      expect(controller.popover).toBeTruthy();
      expect(document.body.contains(controller.popover)).toBe(true);
    });

    test("should not show if already visible", () => {
      controller.isVisible = true;
      const initialPopover = controller.popover;

      controller.show(mockEvent);

      expect(controller.isVisible).toBe(true);
    });

    test("should clear pending hide timeout", () => {
      controller.hideTimeout = setTimeout(() => {}, 100);
      const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");

      controller.show(mockEvent);

      expect(clearTimeoutSpy).toHaveBeenCalled();
    });

    test("should not show if event is missing", () => {
      controller.show(null);

      expect(controller.isVisible).toBe(false);
    });
  });

  describe("hide", () => {
    test("should hide popover and remove from DOM", () => {
      controller.show(mockEvent);
      expect(controller.isVisible).toBe(true);

      controller.hide();

      expect(controller.isVisible).toBe(false);
    });

    test("should not hide if already hidden", () => {
      controller.isVisible = false;
      const removePopoverSpy = jest.spyOn(controller, "removePopover");

      controller.hide();

      expect(removePopoverSpy).not.toHaveBeenCalled();
    });
  });

  describe("hideDelayed", () => {
    test("should set timeout to hide popover", () => {
      jest.useFakeTimers();
      controller.show(mockEvent);
      controller.isVisible = true;

      controller.hideDelayed();

      expect(controller.hideTimeout).toBeTruthy();

      jest.advanceTimersByTime(100);

      expect(controller.isVisible).toBe(false);
      jest.useRealTimers();
    });
  });

  describe("cancelHide", () => {
    test("should clear hide timeout", () => {
      controller.hideTimeout = setTimeout(() => {}, 100);
      const clearTimeoutSpy = jest.spyOn(global, "clearTimeout");

      controller.cancelHide();

      expect(clearTimeoutSpy).toHaveBeenCalled();
      expect(controller.hideTimeout).toBeNull();
    });
  });

  describe("createPopover", () => {
    test("should create popover with user photo when photo URL is provided", () => {
      controller.show(mockEvent);

      const img = controller.popover.querySelector("img");
      expect(img).toBeTruthy();
      expect(img.src).toBe("https://example.com/photo.jpg");
      expect(img.alt).toBe("John Doe");
    });

    test("should create popover with initial when photo URL is not provided", () => {
      element.setAttribute("data-user-popover-user-photo-url-value", "");
      // Recreate controller with updated values
      controller = new MockUserPopoverController(element);
      controller.connect();
      controller.show(mockEvent);

      const initialDiv = controller.popover.querySelector(".bg-teal-600");
      expect(initialDiv).toBeTruthy();
      expect(initialDiv.textContent.trim()).toBe("J");
    });

    test("should include user name in popover", () => {
      controller.show(mockEvent);

      const nameElement = controller.popover.querySelector("h3");
      expect(nameElement).toBeTruthy();
      expect(nameElement.textContent).toBe("John Doe");
    });

    test("should include user description in popover", () => {
      controller.show(mockEvent);

      const descriptionElement = controller.popover.querySelector("p");
      expect(descriptionElement).toBeTruthy();
      expect(descriptionElement.textContent).toBe("Test description");
    });

    test("should show 'No description' when description is empty", () => {
      element.setAttribute("data-user-popover-user-description-value", "");
      // Recreate controller with updated values
      controller = new MockUserPopoverController(element);
      controller.connect();
      controller.show(mockEvent);

      const descriptionElement = controller.popover.querySelector("p");
      expect(descriptionElement.textContent.trim()).toBe("No description");
    });

    test("should show Message button when user is not current user", () => {
      controller.show(mockEvent);

      const button = controller.popover.querySelector("button");
      expect(button).toBeTruthy();
      expect(button.textContent.trim()).toBe("Message");
    });

    test("should not show Message button when user is current user", () => {
      element.setAttribute("data-user-popover-current-user-id-value", "2");
      // Recreate controller with updated values
      controller = new MockUserPopoverController(element);
      controller.connect();
      controller.show(mockEvent);

      const button = controller.popover.querySelector("button");
      expect(button).toBeFalsy();
    });

    test("should not show Message button when userId is missing", () => {
      element.removeAttribute("data-user-popover-user-id-value");
      // Recreate controller with updated values
      controller = new MockUserPopoverController(element);
      controller.connect();
      controller.show(mockEvent);

      const button = controller.popover.querySelector("button");
      expect(button).toBeFalsy();
    });

    test("should apply correct styles to popover", () => {
      controller.show(mockEvent);

      expect(controller.popover.style.position).toBe("fixed");
      expect(controller.popover.style.zIndex).toBe("10000");
      expect(controller.popover.style.background).toBe("white");
    });

    test("should attach mouse events to popover", () => {
      const addEventListenerSpy = jest.spyOn(
        Element.prototype,
        "addEventListener"
      );
      controller.show(mockEvent);

      expect(addEventListenerSpy).toHaveBeenCalledWith(
        "mouseenter",
        expect.any(Function)
      );
      expect(addEventListenerSpy).toHaveBeenCalledWith(
        "mouseleave",
        expect.any(Function)
      );
    });
  });

  describe("positionPopover", () => {
    beforeEach(() => {
      // Mock getBoundingClientRect
      element.getBoundingClientRect = jest.fn(() => ({
        right: 100,
        left: 50,
        top: 50,
        bottom: 100,
        width: 50,
        height: 50,
      }));
    });

    test("should position popover to the right", () => {
      controller.show(mockEvent);

      // Wait for requestAnimationFrame
      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          expect(controller.popover.style.left).toBeTruthy();
          expect(controller.popover.style.top).toBeTruthy();
          resolve();
        });
      });
    });

    test("should position popover to the left when position is left", () => {
      element.setAttribute("data-user-popover-position-value", "left");
      controller.show(mockEvent);

      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          expect(controller.popover.style.left).toBeTruthy();
          expect(controller.popover.style.top).toBeTruthy();
          resolve();
        });
      });
    });

    test("should position popover at top when position is top", () => {
      element.setAttribute("data-user-popover-position-value", "top");
      controller.show(mockEvent);

      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          expect(controller.popover.style.left).toBeTruthy();
          expect(controller.popover.style.top).toBeTruthy();
          resolve();
        });
      });
    });

    test("should position popover at bottom when position is bottom", () => {
      element.setAttribute("data-user-popover-position-value", "bottom");
      controller.show(mockEvent);

      return new Promise((resolve) => {
        requestAnimationFrame(() => {
          expect(controller.popover.style.left).toBeTruthy();
          expect(controller.popover.style.top).toBeTruthy();
          resolve();
        });
      });
    });
  });

  describe("removePopover", () => {
    test("should remove popover from DOM", () => {
      controller.show(mockEvent);
      expect(document.body.contains(controller.popover)).toBe(true);

      controller.removePopover();

      // Wait for fade out timeout
      return new Promise((resolve) => {
        setTimeout(() => {
          expect(controller.popover).toBeNull();
          resolve();
        }, 200);
      });
    });
  });

  describe("escapeHtml", () => {
    test("should escape HTML characters", () => {
      const result = controller.escapeHtml("<script>alert('xss')</script>");
      expect(result).not.toContain("<script>");
      expect(result).toContain("&lt;script&gt;");
    });

    test("should handle plain text", () => {
      const result = controller.escapeHtml("Plain text");
      expect(result).toBe("Plain text");
    });
  });

  describe("openDM", () => {
    let button;

    beforeEach(() => {
      controller.show(mockEvent);
      button = controller.popover.querySelector("button");
    });

    test("should not proceed if userId is missing", async () => {
      element.removeAttribute("data-user-popover-user-id-value");
      controller.userIdValue = null;

      await controller.openDM({
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      });

      expect(global.fetch).not.toHaveBeenCalled();
    });

    test("should check for existing DM first", async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ exists: false }),
      });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      expect(global.fetch).toHaveBeenCalledWith(
        expect.stringContaining("/dms/check_existing"),
        expect.objectContaining({
          method: "GET",
        })
      );
    });

    test("should navigate to existing DM if found", async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          exists: true,
          channel_id: 123,
        }),
      });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      expect(window.location.href).toBe("/channels/123");
    });

    test("should create new DM if none exists", async () => {
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ exists: false }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            success: true,
            redirect_url: "/channels/456",
          }),
        });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(global.fetch).toHaveBeenLastCalledWith(
        "/dms",
        expect.objectContaining({
          method: "POST",
          body: JSON.stringify({ member_ids: [2] }),
        })
      );
      expect(window.location.href).toBe("/channels/456");
    });

    test("should disable button and show loading state", async () => {
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ exists: false }),
      });
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          redirect_url: "/channels/456",
        }),
      });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      const promise = controller.openDM(clickEvent);

      expect(button.disabled).toBe(true);
      expect(button.textContent).toBe("Opening...");

      await promise;
    });

    test("should handle error and restore button state", async () => {
      global.fetch.mockRejectedValueOnce(new Error("Network error"));

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };
      const originalText = button.textContent;

      await controller.openDM(clickEvent);

      expect(button.disabled).toBe(false);
      expect(button.textContent).toBe(originalText);
      expect(global.alert).toHaveBeenCalledWith(
        "Failed to open direct message. Please try again."
      );
    });

    test("should handle failed DM creation", async () => {
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ exists: false }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ success: false }),
        });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      expect(global.alert).toHaveBeenCalled();
    });

    test("should cancel hide timeout when opening DM", async () => {
      controller.hideTimeout = setTimeout(() => {}, 100);
      const cancelHideSpy = jest.spyOn(controller, "cancelHide");

      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({ exists: false }),
      });
      global.fetch.mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          redirect_url: "/channels/456",
        }),
      });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      expect(cancelHideSpy).toHaveBeenCalled();
    });

    test("should include CSRF token in create DM request", async () => {
      global.fetch
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({ exists: false }),
        })
        .mockResolvedValueOnce({
          ok: true,
          json: async () => ({
            success: true,
            redirect_url: "/channels/456",
          }),
        });

      const clickEvent = {
        target: button,
        preventDefault: jest.fn(),
        stopPropagation: jest.fn(),
      };

      await controller.openDM(clickEvent);

      const createCall = global.fetch.mock.calls.find(
        (call) => call[0] === "/dms"
      );
      expect(createCall[1].headers["X-CSRF-Token"]).toBe("test-csrf-token");
    });
  });

  describe("disconnect", () => {
    test("should hide popover on disconnect", () => {
      controller.show(mockEvent);
      const hideSpy = jest.spyOn(controller, "hide");

      controller.disconnect();

      expect(hideSpy).toHaveBeenCalled();
    });
  });
});
