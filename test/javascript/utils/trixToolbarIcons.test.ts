/**
 * The mobile composer send button has an accessible name and a
 * paper-plane icon (the old path read as a warning triangle).
 */
import { injectSendButton } from "../../../app/javascript/react/lib/utils/trixToolbarIcons";

function setupComposer() {
  document.body.innerHTML = `
    <form>
      <div>
        <trix-toolbar><div class="trix-button-row"></div></trix-toolbar>
        <trix-editor></trix-editor>
        <template data-trix-send-button-template></template>
      </div>
    </form>`;
  const editor = document.querySelector<HTMLElement>("trix-editor")!;
  const toolbar = document.querySelector<HTMLElement>("trix-toolbar")!;
  return { editor, toolbar };
}

describe("injectSendButton", () => {
  beforeEach(() => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true });
  });

  it("adds a send button named 'Send message' with the lucide send icon", () => {
    const { editor, toolbar } = setupComposer();

    injectSendButton(editor, toolbar, "[data-trix-send-button-template]");

    const button = toolbar.querySelector<HTMLButtonElement>(
      "button[data-trix-send-button]"
    )!;
    expect(button.getAttribute("aria-label")).toBe("Send message");
    expect(button.type).toBe("submit");
    // Icon-only button: no visible text competing with the aria-label
    expect(button.textContent?.trim()).toBe("");

    const svg = button.querySelector("svg")!;
    expect(svg.getAttribute("aria-hidden")).toBe("true");
    const paths = Array.from(svg.querySelectorAll("path")).map((p) =>
      p.getAttribute("d")
    );
    expect(paths).toContain("M6 12h16");
    expect(paths).not.toContain("M12 19l9 2-9-18-9 18 9-2zm0 0v-8");
  });

  // Brand plum, not the old teal
  it("colors the send button Parletto plum", () => {
    const { editor, toolbar } = setupComposer();

    injectSendButton(editor, toolbar, "[data-trix-send-button-template]");

    const button = toolbar.querySelector<HTMLButtonElement>(
      "button[data-trix-send-button]"
    )!;
    expect(button.classList).toContain("bg-parletto-plum");
    expect(button.classList).toContain("hover:bg-parletto-plum/90");
    expect(button.className).not.toMatch(/teal/);
  });

  // A tap leaves the focus (and the phone keyboard) in the composer
  it("keeps the focus in the editor when pressed", () => {
    const { editor, toolbar } = setupComposer();

    injectSendButton(editor, toolbar, "[data-trix-send-button-template]");

    const button = toolbar.querySelector<HTMLButtonElement>(
      "button[data-trix-send-button]"
    )!;
    const mousedown = new MouseEvent("mousedown", {
      bubbles: true,
      cancelable: true,
    });
    button.dispatchEvent(mousedown);
    expect(mousedown.defaultPrevented).toBe(true);
  });
});
