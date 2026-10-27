/**
 * PCORE-168: the "Delete account" section of Settings → About Me.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { DeleteAccountSection } from "../../../app/javascript/react/components/forms/DeleteAccountSection";
import { usersService } from "../../../app/javascript/react/lib/services/users";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

jest.mock("../../../app/javascript/react/lib/services/users", () => ({
  usersService: { deleteAccount: jest.fn() },
}));

describe("DeleteAccountSection", () => {
  let container: HTMLDivElement;
  let root: Root;
  let navigate: jest.Mock;

  // The dialog renders in a portal on document.body.
  const passwordInput = () =>
    document.querySelector<HTMLInputElement>("#delete_account_current_password");

  const buttonByText = (text: string) =>
    Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
      (b) => b.textContent?.trim() === text,
    );

  const click = async (el: HTMLElement) => {
    await act(async () => {
      el.click();
    });
  };

  const typePassword = async (value: string) => {
    const input = passwordInput()!;
    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, value);
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  };

  beforeEach(async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    navigate = jest.fn();
    (usersService.deleteAccount as jest.Mock).mockReset();
    await act(async () => {
      root.render(<DeleteAccountSection navigate={navigate} />);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("explains what is removed and what stays, with the dialog closed", () => {
    expect(container.textContent).toContain("Delete account");
    expect(container.textContent).toContain('shown as "Deleted user"');
    expect(passwordInput()).toBeNull();
  });

  it("asks for the current password and keeps the confirm button disabled until it is typed", async () => {
    await click(buttonByText("Delete account")!);

    expect(document.body.textContent).toContain("Delete your account?");
    expect(document.body.textContent).toContain("only member of an organization, it's deleted too");
    expect(passwordInput()!.type).toBe("password");
    expect(buttonByText("Delete my account")!.disabled).toBe(true);

    await typePassword("password123");
    expect(buttonByText("Delete my account")!.disabled).toBe(false);
  });

  it("deletes with the password and goes to the login page", async () => {
    (usersService.deleteAccount as jest.Mock).mockResolvedValue({ success: true, redirect_url: "/login" });

    await click(buttonByText("Delete account")!);
    await typePassword("password123");
    await click(buttonByText("Delete my account")!);

    expect(usersService.deleteAccount).toHaveBeenCalledWith({ current_password: "password123" });
    expect(navigate).toHaveBeenCalledWith("/login");
  });

  it("shows the server's 422 message in the dialog and stays put", async () => {
    (usersService.deleteAccount as jest.Mock).mockRejectedValue({
      status: 422,
      message: "Current password is incorrect",
      data: { errors: ["Current password is incorrect"] },
    });

    await click(buttonByText("Delete account")!);
    await typePassword("wrong-password");
    await click(buttonByText("Delete my account")!);

    expect(document.querySelector('[role="alert"]')!.textContent).toBe("Current password is incorrect");
    expect(navigate).not.toHaveBeenCalled();
    expect(passwordInput()!.value).toBe("wrong-password");
  });
});
