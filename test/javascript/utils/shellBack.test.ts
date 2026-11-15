/**
 * The Android app's back button asks the page first: an open dialog or
 * menu closes (Escape), then the newest registered closer; false lets the
 * app go back in history or leave.
 */
import {
  handleShellBack,
  installShellBack,
  onShellBack,
} from "../../../app/javascript/react/lib/utils/shellBack";

describe("shell back", () => {
  afterEach(() => {
    document.body.innerHTML = "";
    delete window.parlettoShellBack;
  });

  it("returns false when nothing is open", () => {
    expect(handleShellBack()).toBe(false);
  });

  it("sends Escape to an open dialog or menu before any closer", () => {
    const close = jest.fn();
    const unregister = onShellBack(close);
    document.body.innerHTML = '<div role="menu"><button>Mute</button></div>';
    document.querySelector("button")!.focus();
    const keys: string[] = [];
    const listener = (event: KeyboardEvent) => keys.push(event.key);
    document.addEventListener("keydown", listener);

    expect(handleShellBack()).toBe(true);
    expect(keys).toEqual(["Escape"]);
    expect(close).not.toHaveBeenCalled();

    document.removeEventListener("keydown", listener);
    unregister();
  });

  it("closes the newest registered thing first", () => {
    const calls: string[] = [];
    const unregisterThread = onShellBack(() => calls.push("thread"));
    const unregisterMenu = onShellBack(() => calls.push("menu"));

    expect(handleShellBack()).toBe(true);
    unregisterMenu();
    expect(handleShellBack()).toBe(true);
    unregisterThread();
    expect(handleShellBack()).toBe(false);
    expect(calls).toEqual(["menu", "thread"]);
  });

  it("is only installed inside the app", () => {
    const userAgent = jest.spyOn(navigator, "userAgent", "get");
    userAgent.mockReturnValue("Mozilla/5.0 Chrome/133");
    installShellBack();
    expect(window.parlettoShellBack).toBeUndefined();

    userAgent.mockReturnValue("Mozilla/5.0 Chrome/133 ParlettoApp/0.1");
    installShellBack();
    expect(window.parlettoShellBack).toBe(handleShellBack);
    userAgent.mockRestore();
  });
});
