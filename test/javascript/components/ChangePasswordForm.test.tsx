/**
 * PCORE-167: the "Change password" section of Settings → About Me.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { ChangePasswordForm } from "../../../app/javascript/react/components/forms/ChangePasswordForm";
import { usersService } from "../../../app/javascript/react/lib/services/users";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { changePassword: jest.fn() },
}));

jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

describe("ChangePasswordForm", () => {
  let container: HTMLDivElement;
  let root: Root;

  const type = async (selector: string, value: string) => {
    const input = container.querySelector<HTMLInputElement>(selector)!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  const fillAndSubmit = async (current: string, password: string, confirmation: string) => {
    await type("#current_password", current);
    await type("#new_password", password);
    await type("#new_password_confirmation", confirmation);
    await act(async () => {
      container.querySelector("form")!.dispatchEvent(
        new Event("submit", { bubbles: true, cancelable: true }),
      );
    });
  };

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    (usersService.changePassword as jest.Mock).mockReset();
    await act(async () => {
      root.render(<ChangePasswordForm />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("renders the current, new and confirmation fields", () => {
    expect(container.textContent).toContain("Change password");
    expect(container.querySelector<HTMLInputElement>("#current_password")!.type).toBe("password");
    expect(container.querySelector<HTMLInputElement>("#new_password")!.type).toBe("password");
    expect(container.querySelector<HTMLInputElement>("#new_password_confirmation")!.type).toBe("password");
  });

  it("submits the passwords, clears the fields and says other sessions were signed out", async () => {
    (usersService.changePassword as jest.Mock).mockResolvedValue({ success: true, password_changed: true });

    await fillAndSubmit("password123", "new-secret-1", "new-secret-1");

    expect(usersService.changePassword).toHaveBeenCalledWith({
      current_password: "password123",
      password: "new-secret-1",
      password_confirmation: "new-secret-1",
    });
    expect(container.querySelector('[role="status"]')!.textContent).toContain(
      "signed out on your other devices",
    );
    expect(container.querySelector<HTMLInputElement>("#current_password")!.value).toBe("");
    expect(container.querySelector<HTMLInputElement>("#new_password")!.value).toBe("");
    expect(container.querySelector('[role="alert"]')).toBeNull();
  });

  it("shows the server's 422 message inline", async () => {
    (usersService.changePassword as jest.Mock).mockRejectedValue({
      status: 422,
      message: "Current password is incorrect",
      data: { errors: ["Current password is incorrect"] },
    });

    await fillAndSubmit("wrong-password", "new-secret-1", "new-secret-1");

    expect(container.querySelector('[role="alert"]')!.textContent).toBe("Current password is incorrect");
    expect(container.querySelector('[role="status"]')).toBeNull();
    // The fields stay filled so the user can correct the current password.
    expect(container.querySelector<HTMLInputElement>("#new_password")!.value).toBe("new-secret-1");
  });

  it("hints the 8-character minimum and shows the server's weak-password error inline", async () => {
    expect(container.textContent).toContain("At least 8 characters.");
    expect(container.querySelector<HTMLInputElement>("#new_password")!.minLength).toBe(8);

    const message = "Password must be at least 8 characters and not a commonly used password";
    (usersService.changePassword as jest.Mock).mockRejectedValue({
      status: 422,
      message,
      data: { errors: [message] },
    });

    await fillAndSubmit("password123", "qwertyuiop", "qwertyuiop");

    expect(container.querySelector('[role="alert"]')!.textContent).toBe(message);
  });

  it("does not submit when the confirmation doesn't match", async () => {
    await fillAndSubmit("password123", "new-secret-1", "new-secret-2");

    expect(usersService.changePassword).not.toHaveBeenCalled();
    expect(container.querySelector('[role="alert"]')!.textContent).toBe(
      "New password and confirmation don't match.",
    );
  });
});
