/**
 * PCORE-188: the Rails flash shown as toasts is announced by screen readers.
 * The notice goes to a role="status" region and the alert to a role="alert"
 * region. Both are in the DOM, empty, before the message is put in them.
 */
import React, { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { toast } from "sonner";
import { FlashToasts } from "../../../app/javascript/react/components/layout/FlashToasts";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

describe("FlashToasts", () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    jest.useFakeTimers();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    delete document.body.dataset.toastNoticeValue;
    delete document.body.dataset.toastAlertValue;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  const status = () => container.querySelector('[role="status"]');
  const alert = () => container.querySelector('[role="alert"]');

  it("announces the notice in a status region and the alert in an alert region", () => {
    document.body.dataset.toastNoticeValue = "Your account has been deleted.";
    document.body.dataset.toastAlertValue = "Something went wrong.";

    act(() => root.render(<FlashToasts />));

    // Present and empty at mount, so assistive tech registers them first.
    expect(status()).not.toBeNull();
    expect(alert()).not.toBeNull();
    expect(status()!.textContent).toBe("");
    expect(alert()!.textContent).toBe("");

    act(() => {
      jest.runAllTimers();
    });

    expect(status()!.textContent).toBe("Your account has been deleted.");
    expect(alert()!.textContent).toBe("Something went wrong.");
    expect(status()!.textContent).not.toContain("Something went wrong.");
  });

  it("shows the toasts for at least 5 seconds without a second announcement", () => {
    document.body.dataset.toastNoticeValue = "Your account has been deleted.";

    act(() => root.render(<FlashToasts />));

    expect(toast.success).toHaveBeenCalledTimes(1);
    const [message, options] = (toast.success as jest.Mock).mock.calls[0];
    expect(options.id).toBe("flash-notice");
    expect(options.duration).toBeGreaterThanOrEqual(5000);
    expect(message.props["aria-hidden"]).toBe("true");
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("keeps empty live regions when there is no flash", () => {
    act(() => root.render(<FlashToasts />));
    act(() => {
      jest.runAllTimers();
    });

    expect(status()!.textContent).toBe("");
    expect(alert()!.textContent).toBe("");
    expect(toast.success).not.toHaveBeenCalled();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
