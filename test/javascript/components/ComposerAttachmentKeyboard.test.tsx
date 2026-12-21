/**
 * On Android, after attaching an image, Gboard stopped suggesting words,
 * autocorrecting and capitalising in the composer (PCORE-701). Two causes:
 *
 * - The remove (x) buttons were added to the editor's DOM only, so Trix's
 *   own render never matched it, and every keystroke replaced the editor's
 *   whole content, the text being typed included. That resets the keyboard.
 * - Trix keeps a zero-width character after each attachment and puts the
 *   caret after it, so the word typed next started with it. On a touch
 *   keyboard the caret now goes to a new line after a file.
 *
 * Runs the real Trix, the real upload hook and the real attach menu.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

// The editor element, the toolbar and the uploads are real; the rest of the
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
    useTrixFileUpload: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useTrixFileUpload"
    ).useTrixFileUpload,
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

// An upload that is still in flight
class PendingXHR {
  upload = { addEventListener: jest.fn() };
  addEventListener = jest.fn();
  open = jest.fn();
  setRequestHeader = jest.fn();
  send = jest.fn();
}

const OBJECT_REPLACEMENT = "￼";

describe("typing after attaching a file", () => {
  let container: HTMLDivElement;
  let root: Root;
  let clicked: HTMLInputElement[];
  const originalXHR = window.XMLHttpRequest;

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
    // Trix previews images through an object URL
    URL.createObjectURL = jest.fn(() => "blob:preview");
    URL.revokeObjectURL = jest.fn();
  });

  beforeEach(async () => {
    clicked = [];
    jest
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(function (this: HTMLInputElement) {
        clicked.push(this);
      });
    window.XMLHttpRequest = PendingXHR as unknown as typeof XMLHttpRequest;
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    (HTMLInputElement.prototype.click as jest.Mock).mockRestore();
    window.XMLHttpRequest = originalXHR;
  });

  // A touch screen matches (pointer: coarse); a mouse doesn't
  const usePointer = (coarse: boolean) => {
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      matches: query === "(pointer: coarse)" ? coarse : false,
      media: query,
      addEventListener: jest.fn(),
      removeEventListener: jest.fn(),
    }));
  };

  const settle = async (ms = 0) => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  };

  const renderComposer = async () => {
    await act(async () => {
      root.render(
        <MessageForm
          channelId={7}
          organizationId={1}
          userId={2}
          ariaLabel="Message #general"
        />
      );
    });
    // useTrixToolbar sets up the toolbar 50ms after trix-initialize
    await settle(100);
    return container.querySelector<TrixEditorElement>("trix-editor")!;
  };

  const photo = () => new File(["png"], "photo.png", { type: "image/png" });

  // Attach button, Photos & videos, then the picker answers
  const pickPhoto = async () => {
    const attach = container.querySelector(".trix-button--icon-attach")!;
    await act(async () => {
      attach.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );
      attach.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    });
    const item = [
      ...document.body.querySelectorAll<HTMLButtonElement>("[role='menuitem']"),
    ].find((button) => button.textContent === "Photos & videos")!;
    // The menu item takes focus from the editor, as a tap does
    item.focus();
    await act(async () => item.click());
    const input = clicked[0];
    Object.defineProperty(input, "files", { value: [photo()] });
    await act(async () => {
      input.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await settle();
  };

  const attributes = (element: Element) =>
    Object.fromEntries(
      ["role", "aria-label", "contenteditable", "class", "placeholder", "input"].map(
        (name) => [name, element.getAttribute(name)]
      )
    );

  describe("on a touch screen", () => {
    beforeEach(() => usePointer(true));

    it("keeps the same editor, with its attributes, and focuses it", async () => {
      const editor = await renderComposer();
      const before = attributes(editor);

      await pickPhoto();

      expect(container.querySelector("trix-editor")).toBe(editor);
      expect(attributes(editor)).toEqual(before);
      expect(editor.editor!.getDocument().getAttachments!()).toHaveLength(1);
      // The editor itself, not the menu, a file input or a caption
      expect(document.activeElement).toBe(editor);
    });

    it("puts the caret on a new line after the photo", async () => {
      const editor = await renderComposer();

      await pickPhoto();

      expect(editor.editor!.getDocument().toString()).toBe(
        `${OBJECT_REPLACEMENT}\n\n`
      );
      expect(editor.editor!.getSelectedRange()).toEqual([2, 2]);
    });

    it("leaves the editor's content in place while typing", async () => {
      const editor = await renderComposer();
      await pickPhoto();
      // Typed through the API, the text isn't in the DOM yet, so Trix
      // renders it once
      await act(async () => editor.editor!.insertString("Hello"));
      await settle(20);
      const figure = editor.querySelector("figure")!;
      const text = editor.firstElementChild!.lastChild;
      expect(figure.querySelectorAll(".attachment-delete")).toHaveLength(1);

      // Trix renders again after every keystroke, the browser having
      // already typed it; the editor now matches what Trix renders
      const { editorController } = editor as unknown as {
        editorController: { render(): void };
      };
      await act(async () => editorController.render());

      expect(editor.editor!.getDocument().toString()).toBe(
        `${OBJECT_REPLACEMENT}\nHello\n`
      );
      expect(editor.querySelector("figure")).toBe(figure);
      expect(editor.firstElementChild!.lastChild).toBe(text);
      expect(figure.querySelectorAll(".attachment-delete")).toHaveLength(1);
    });

    it("keeps the remove button out of what is sent and copied", async () => {
      const editor = await renderComposer();
      await pickPhoto();
      const Trix = (
        window as unknown as {
          Trix: { views: { DocumentView: { render(doc: unknown): HTMLElement } } };
        }
      ).Trix;

      expect(editor.querySelector(".attachment-delete")).not.toBeNull();
      const copied = Trix.views.DocumentView.render(editor.editor!.getDocument());
      expect(copied.querySelector("figure")).not.toBeNull();
      expect(copied.querySelector(".attachment-delete")).toBeNull();
      expect(editor.value).not.toContain("attachment-delete");
    });

    it("leaves a file added while the editor isn't focused where it is", async () => {
      const editor = await renderComposer();

      // As a voice clip is, sent straight away
      await act(async () => editor.editor!.insertFiles!([photo()]));
      await settle();

      expect(editor.editor!.getDocument().toString()).toBe(
        `${OBJECT_REPLACEMENT}\n`
      );
    });
  });

  describe("with a mouse", () => {
    beforeEach(() => usePointer(false));

    it("keeps the caret right after the file", async () => {
      const editor = await renderComposer();
      editor.focus();

      await act(async () => editor.editor!.insertFiles!([photo()]));
      await settle();

      expect(editor.editor!.getDocument().toString()).toBe(
        `${OBJECT_REPLACEMENT}\n`
      );
      expect(editor.editor!.getSelectedRange()).toEqual([1, 1]);
    });
  });
});
