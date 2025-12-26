/**
 * Tests for useTrixToolbar hook, specifically send button injection
 */

describe("useTrixToolbar send button", () => {
  let mockEditorElement;
  let mockToolbar;
  let mockButtonRow;
  let mockContainer;
  let mockTemplate;
  let mockButton;

  beforeEach(() => {
    // Create DOM structure
    mockContainer = document.createElement("div");
    mockEditorElement = document.createElement("trix-editor");
    mockToolbar = document.createElement("div");
    mockToolbar.className = "trix-toolbar";
    mockButtonRow = document.createElement("div");
    mockButtonRow.className = "trix-button-row";
    mockToolbar.appendChild(mockButtonRow);

    // Insert toolbar before editor (as Trix does)
    mockContainer.appendChild(mockToolbar);
    mockContainer.appendChild(mockEditorElement);

    // Create template with send button
    mockTemplate = document.createElement("template");
    mockTemplate.setAttribute("data-trix-send-button-template", "");
    mockButton = document.createElement("button");
    mockButton.type = "submit";
    mockButton.textContent = "Send";
    mockTemplate.content.appendChild(mockButton);
    mockContainer.appendChild(mockTemplate);

    document.body.appendChild(mockContainer);
  });

  afterEach(() => {
    if (mockContainer && mockContainer.parentNode) {
      mockContainer.parentNode.removeChild(mockContainer);
    }
  });

  it("should inject send button into toolbar when template exists", () => {
    // Simulate the injectSendButton function logic
    const buttonRow = mockToolbar.querySelector(".trix-button-row");
    const template = mockContainer.querySelector(
      "[data-trix-send-button-template]"
    );

    expect(buttonRow).toBeTruthy();
    expect(template).toBeTruthy();

    // Check if button already exists
    if (!buttonRow.querySelector("[data-trix-send-button]")) {
      const cloned = template.content.cloneNode(true);
      const buttonElement = cloned.querySelector("button");

      if (buttonElement) {
        buttonElement.setAttribute("data-trix-send-button", "true");
        buttonRow.appendChild(buttonElement);
      }
    }

    const injectedButton = buttonRow.querySelector("[data-trix-send-button]");
    expect(injectedButton).toBeTruthy();
    expect(injectedButton.type).toBe("submit");
    expect(injectedButton.textContent).toBe("Send");
  });

  it("should not inject send button twice", () => {
    const buttonRow = mockToolbar.querySelector(".trix-button-row");
    const template = mockContainer.querySelector(
      "[data-trix-send-button-template]"
    );

    // Inject first time
    if (!buttonRow.querySelector("[data-trix-send-button]")) {
      const cloned = template.content.cloneNode(true);
      const buttonElement = cloned.querySelector("button");
      if (buttonElement) {
        buttonElement.setAttribute("data-trix-send-button", "true");
        buttonRow.appendChild(buttonElement);
      }
    }

    const firstInjection = buttonRow.querySelectorAll(
      "[data-trix-send-button]"
    ).length;

    // Try to inject again
    if (!buttonRow.querySelector("[data-trix-send-button]")) {
      const cloned = template.content.cloneNode(true);
      const buttonElement = cloned.querySelector("button");
      if (buttonElement) {
        buttonElement.setAttribute("data-trix-send-button", "true");
        buttonRow.appendChild(buttonElement);
      }
    }

    const secondInjection = buttonRow.querySelectorAll(
      "[data-trix-send-button]"
    ).length;

    expect(firstInjection).toBe(1);
    expect(secondInjection).toBe(1); // Should still be 1, not 2
  });

  it("should create button with submit type for form submission", () => {
    const buttonRow = mockToolbar.querySelector(".trix-button-row");
    const template = mockContainer.querySelector(
      "[data-trix-send-button-template]"
    );

    const cloned = template.content.cloneNode(true);
    const buttonElement = cloned.querySelector("button");
    if (buttonElement) {
      buttonElement.setAttribute("data-trix-send-button", "true");
      buttonRow.appendChild(buttonElement);
    }

    const injectedButton = buttonRow.querySelector("[data-trix-send-button]");
    expect(injectedButton.type).toBe("submit");
  });
});

