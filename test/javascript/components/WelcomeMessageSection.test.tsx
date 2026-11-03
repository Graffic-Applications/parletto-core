/**
 * PCORE-259: Settings → Details → Welcome message. Owners write it with a live
 * preview; blank turns it off. Saving refreshes the organizations so the org
 * menu offers it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { WelcomeMessageSection } from "../../../app/javascript/react/components/forms/WelcomeMessageSection";
import { welcomeMessageService } from "../../../app/javascript/react/lib/services/welcomeMessage";
import { toast } from "sonner";

jest.mock("../../../app/javascript/react/lib/services/welcomeMessage", () => ({
  welcomeMessageService: { show: jest.fn(), update: jest.fn() },
}));

const mockRefreshOrganizations = jest.fn();
jest.mock("../../../app/javascript/react/contexts/OrganizationContext", () => ({
  useOrganization: () => ({ refreshOrganizations: mockRefreshOrganizations }),
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const showMock = welcomeMessageService.show as jest.Mock;
const updateMock = welcomeMessageService.update as jest.Mock;

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });

// React tracks the value through its own setter, so set it the native way
const type = (textarea: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });

describe("WelcomeMessageSection", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    showMock.mockResolvedValue({ success: true, message: null, max_length: 2000 });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    jest.clearAllMocks();
  });

  const render = async () => {
    await act(async () => root.render(<WelcomeMessageSection />));
    await flush();
  };

  const textarea = () => container.querySelector<HTMLTextAreaElement>("#welcome-message")!;
  const save = () => Array.from(container.querySelectorAll("button")).find((b) => b.textContent === "Save welcome message")!;
  const preview = () => container.querySelector("[data-welcome-message-preview]");

  it("previews the message and saves it", async () => {
    updateMock.mockResolvedValue({ success: true, message: "Hi **all**", max_length: 2000 });
    await render();

    expect(container.textContent).toContain("Shown once to people who join");
    expect(preview()).toBeNull();
    expect(save().disabled).toBe(true);

    await type(textarea(), "Hi **all**");
    expect(preview()?.querySelector("strong")?.textContent).toBe("all");
    expect(container.querySelector("#welcome-message-count")?.textContent).toBe("10 / 2000");

    await act(async () => save().click());
    await flush();

    expect(updateMock).toHaveBeenCalledWith("Hi **all**");
    expect(toast.success).toHaveBeenCalledWith("Welcome message saved");
    expect(mockRefreshOrganizations).toHaveBeenCalled();
  });

  it("turns it off when cleared", async () => {
    showMock.mockResolvedValue({ success: true, message: "Hello", max_length: 2000 });
    updateMock.mockResolvedValue({ success: true, message: null, max_length: 2000 });
    await render();
    expect(textarea().value).toBe("Hello");

    await type(textarea(), "");
    await act(async () => save().click());
    await flush();

    expect(updateMock).toHaveBeenCalledWith("");
    expect(toast.success).toHaveBeenCalledWith("Welcome message turned off");
  });

  it("won't save more than the limit", async () => {
    showMock.mockResolvedValue({ success: true, message: null, max_length: 5 });
    await render();

    await type(textarea(), "too long");
    expect(save().disabled).toBe(true);
  });
});
