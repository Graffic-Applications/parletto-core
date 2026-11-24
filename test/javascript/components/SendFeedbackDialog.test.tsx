/**
 * "Send feedback" in the user menu: one required box, sent with the page,
 * the app version and revision Settings shows, and the browser; a toast
 * thanks the person. The menu entry opens it.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { toast } from "sonner";
import { SendFeedbackDialog } from "../../../app/javascript/react/components/dialogs/SendFeedbackDialog";
import { UserSettingsPage } from "../../../app/javascript/react/components/pages/UserSettingsPage";
import { feedbackService } from "../../../app/javascript/react/lib/services/feedback";
import { ApiError } from "../../../app/javascript/react/lib/api";

jest.mock("../../../app/javascript/react/lib/services/feedback", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/services/feedback"),
  feedbackService: { create: jest.fn() },
}));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock("../../../app/javascript/react/components/forms/UserSettingsForm", () => ({
  UserSettingsForm: () => null,
}));
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 5, name: "Ada" } }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const create = feedbackService.create as jest.Mock;

// React tracks textarea values itself, so set them through the native setter
const typeInto = (textarea: HTMLTextAreaElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  act(() => {
    setter.call(textarea, value);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const button = (text: string) =>
  Array.from(document.querySelectorAll("button")).find(
    (b) => b.textContent?.trim() === text
  ) as HTMLButtonElement | undefined;

const box = () => document.getElementById("feedback-body") as HTMLTextAreaElement;

const send = async () => {
  await act(async () => {
    box().closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
};

describe("SendFeedbackDialog", () => {
  let container: HTMLDivElement;
  let root: Root;
  let onClose: jest.Mock;

  beforeEach(() => {
    create.mockReset();
    (toast.success as jest.Mock).mockReset();
    document.body.dataset.parlettoAppVersion = "0.1.3+unreleased";
    document.body.dataset.parlettoRevision = "9f9baa1";
    window.history.pushState({}, "", "/organizations/7/channels/3");
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    onClose = jest.fn();
    act(() => {
      root.render(<SendFeedbackDialog isOpen onClose={onClose} />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete document.body.dataset.parlettoAppVersion;
    delete document.body.dataset.parlettoRevision;
  });

  it("shows the title, the helper line, one box and Cancel / Send", () => {
    expect(document.body.textContent).toContain("Send feedback");
    expect(document.body.textContent).toContain(
      "Tell us what broke or what you wish Parletto did. We attach the page you are on and your app version."
    );
    expect(document.querySelectorAll("textarea")).toHaveLength(1);
    expect(box().required).toBe(true);
    expect(box().minLength).toBe(2);
    expect(box().maxLength).toBe(4000);
    expect(button("Cancel")).toBeDefined();
    expect(button("Send")).toBeDefined();
  });

  it("needs at least 2 characters besides spaces before it sends", async () => {
    expect(button("Send")!.disabled).toBe(true);
    typeInto(box(), "  x  ");
    expect(button("Send")!.disabled).toBe(true);
    await send();
    expect(create).not.toHaveBeenCalled();

    typeInto(box(), "ok");
    expect(button("Send")!.disabled).toBe(false);
  });

  it("sends the text with the page, version, revision and browser, thanks and closes", async () => {
    create.mockResolvedValueOnce({ feedback: { id: 1 } });
    typeInto(box(), "  The thread panel didn't open.  ");
    await send();

    expect(create).toHaveBeenCalledWith("The thread panel didn't open.", {
      page_url: "http://localhost/organizations/7/channels/3",
      app_version: "0.1.3+unreleased",
      revision: "9f9baa1",
      user_agent: navigator.userAgent,
    });
    expect(toast.success).toHaveBeenCalledWith("Thanks, your feedback is in.");
    expect(onClose).toHaveBeenCalled();
  });

  it("keeps the text and says why when the server refuses it", async () => {
    create.mockRejectedValueOnce(new ApiError("Too Many Requests", 429, { errors: ["Rate limit exceeded"] }));
    typeInto(box(), "Another one");
    await send();

    expect(document.querySelector("[role='alert']")!.textContent).toBe(
      "You've sent a lot of feedback this hour. Try again later."
    );
    expect(box().value).toBe("Another one");
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();

    create.mockRejectedValueOnce(new ApiError("Unprocessable", 422, { errors: ["Body is too long"] }));
    await send();
    expect(document.querySelector("[role='alert']")!.textContent).toBe("Body is too long");
  });

  it("Cancel closes without sending", () => {
    act(() => button("Cancel")!.click());
    expect(onClose).toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });
});

describe("Send feedback in the user menu", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  // /user/settings alone is the menu on a phone, with no content pane
  it.each(["/user/settings", "/user/settings/about"])("opens the dialog from %s", (path) => {
    act(() => {
      root.render(
        <MemoryRouter initialEntries={[path]}>
          <UserSettingsPage />
        </MemoryRouter>
      );
    });
    expect(box()).toBeNull();

    const entry = Array.from(container.querySelectorAll("button")).find(
      (b) => b.textContent === "Send feedback"
    )!;
    act(() => entry.click());
    expect(box()).not.toBeNull();
  });
});
