/**
 * On a phone the DM composer showed no way to attach a photo. The
 * attach button was there, last in the toolbar row, but beneath the Create
 * poll, Send later and Send buttons pinned at the row's right end. It sits
 * beside the link button now (PCORE-459), the pair pinned by the phone
 * stylesheet so it stays in view. Runs the real Trix and the real toolbar
 * setup, with actiontext.css loaded.
 */
import fs from "fs";
import path from "path";
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

// The editor element itself and the toolbar setup are real; the rest of the
// editor hooks are stubbed
jest.mock("../../../app/javascript/react/lib/hooks", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useRef } = require("react");
  return {
    useSlashCommandAutocomplete: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
    ).useSlashCommandAutocomplete,
    useTrixEditor: () => ({ editorRef: useRef(null), loadContent: jest.fn() }),
    useTrixToolbar: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useTrixToolbar"
    ).useTrixToolbar,
    useTrixFileUpload: () => ({
      isUploading: false,
      progress: 0,
      progressPosition: null,
      pendingUploads: 0,
    }),
    useTrixAutoResize: jest.fn(),
    useTrixMobileKeyboard: jest.fn(),
    useMentionAutocomplete: () => ({
      isOpen: false,
      filteredMembers: [],
      selectedIndex: 0,
      position: null,
      selectMember: jest.fn(),
    }),
    useTrixShortcuts: jest.fn(),
    useTrixMarkdownShortcuts: jest.fn(),
    useTrixRichContent: jest.fn(),
  };
});

jest.mock("../../../app/javascript/react/lib/hooks/useMessageSubmission", () => ({
  useMessageSubmission: () => ({ submitForm: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useDraft", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useDraft"),
  useDraft: () => ({ clearDraft: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/lib/hooks/useTypingIndicator", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/hooks/useTypingIndicator"),
  useTypingIndicator: () => [],
}));

jest.mock("../../../app/javascript/react/lib/hooks/useScheduledMessages", () => ({
  useScheduledMessages: () => ({ scheduled: [], refresh: jest.fn() }),
}));

jest.mock("../../../app/javascript/react/components/dialogs/CreatePollDialog", () => ({
  CreatePollDialog: () => null,
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const PHONE_MEDIA = "(max-width: 767px)";

// The phone rules of actiontext.css, from the page's stylesheet
const phoneRules = (): CSSStyleRule[] =>
  [...document.styleSheets]
    .flatMap((sheet) => [...sheet.cssRules])
    .filter(
      (rule): rule is CSSMediaRule =>
        rule instanceof CSSMediaRule && rule.conditionText === PHONE_MEDIA
    )
    .flatMap((rule) => [...rule.cssRules] as CSSStyleRule[]);

// The phone declarations that apply to an element, later rules winning
const phoneStyle = (element: Element) => {
  const style: Record<string, string> = {};
  phoneRules()
    .filter((rule) => element.matches(rule.selectorText))
    .forEach((rule) => {
      for (let i = 0; i < rule.style.length; i++) {
        const name = rule.style[i];
        style[name] = rule.style.getPropertyValue(name);
      }
    });
  return style;
};

describe("the DM composer's attach button on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  let stylesheet: HTMLStyleElement;

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    stylesheet = document.createElement("style");
    stylesheet.textContent = fs.readFileSync(
      path.join(__dirname, "../../../app/assets/stylesheets/actiontext.css"),
      "utf8"
    );
    document.head.appendChild(stylesheet);
    // A phone, so the toolbar gets its send button
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));

    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    stylesheet.remove();
  });

  const renderComposer = async (props: { isDirectMessage?: boolean }) => {
    await act(async () => {
      root.render(
        <MessageForm
          channelId={7}
          organizationId={1}
          userId={2}
          ariaLabel="Message Alice"
          {...props}
        />
      );
    });
    // useTrixToolbar sets up the toolbar 50ms after trix-initialize
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    const toolbar = container.querySelector("trix-toolbar")!;
    expect(toolbar.querySelector("button[aria-label='Create poll']")).not.toBeNull();
    expect(toolbar.querySelector("[data-trix-send-button]")).not.toBeNull();
    return toolbar;
  };

  it("has an attach button beside link, pinned clear of the right-hand buttons", async () => {
    const toolbar = await renderComposer({ isDirectMessage: true });

    const attach = toolbar.querySelector<HTMLButtonElement>(
      ".trix-button--icon-attach"
    )!;
    expect(attach).not.toBeNull();
    expect(attach.getAttribute("data-trix-action")).toBe("attachFiles");
    expect(attach.querySelector("svg")).not.toBeNull();

    expect(attach.previousElementSibling).toBe(
      toolbar.querySelector(".trix-button--icon-link")
    );
    const group = attach.closest(".trix-button-group")!;
    expect(phoneStyle(group)).toMatchObject({
      position: "sticky",
      left: "0",
      right: "8.75rem",
    });
    expect(phoneStyle(group).order).toBeUndefined();
    // 44px tap target
    expect(phoneStyle(attach)).toMatchObject({
      width: "2.75rem",
      height: "2.75rem",
    });
  });

  it("opens the file picker when tapped", async () => {
    const toolbar = await renderComposer({ isDirectMessage: true });
    const picked: HTMLInputElement[] = [];
    const click = jest
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(function (this: HTMLInputElement) {
        picked.push(this);
      });

    const attach = toolbar.querySelector<HTMLButtonElement>(
      ".trix-button--icon-attach"
    )!;
    attach.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    await act(async () => attach.click());
    // With a mouse the composer's attach menu opens first (PCORE-913)
    const upload = [
      ...document.body.querySelectorAll<HTMLButtonElement>("[role='menuitem']"),
    ].find((item) => item.textContent === "Upload from your computer")!;
    await act(async () => upload.click());
    click.mockRestore();

    expect(picked).toHaveLength(1);
    expect(picked[0].type).toBe("file");
    expect(picked[0].multiple).toBe(true);
  });

  it("is pinned the same way in a channel composer", async () => {
    const toolbar = await renderComposer({});
    const group = toolbar
      .querySelector(".trix-button--icon-attach")!
      .closest(".trix-button-group")!;
    expect(phoneStyle(group)).toMatchObject({
      position: "sticky",
      left: "0",
      right: "8.75rem",
    });
  });
});
