/**
 * On Android the attach button opened the Files app (PCORE-618): Trix's file
 * input has no accept, so Chrome and the app's web view hand it to the
 * generic document picker. On touch devices the button now opens a menu:
 * Photos & videos (the Android Photo Picker), Camera and File. With a mouse
 * it still opens Trix's plain file dialog. Runs the real Trix and the real
 * toolbar setup.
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

describe("the composer's attach button", () => {
  let container: HTMLDivElement;
  let root: Root;
  let clicked: HTMLInputElement[];

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    clicked = [];
    jest
      .spyOn(HTMLInputElement.prototype, "click")
      .mockImplementation(function (this: HTMLInputElement) {
        clicked.push(this);
      });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    (HTMLInputElement.prototype.click as jest.Mock).mockRestore();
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
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    return container.querySelector<HTMLButtonElement>(
      ".trix-button--icon-attach"
    )!;
  };

  // As a tap or a click arrives: Trix acts on the mousedown
  const tap = async (element: Element) => {
    await act(async () => {
      element.dispatchEvent(
        new MouseEvent("mousedown", { bubbles: true, cancelable: true })
      );
      element.dispatchEvent(
        new MouseEvent("click", { bubbles: true, cancelable: true })
      );
    });
  };

  const menu = () =>
    document.body.querySelector<HTMLElement>("[role='menu'][aria-label='Attach']");

  const menuItem = (label: string) =>
    [...menu()!.querySelectorAll<HTMLButtonElement>("[role='menuitem']")].find(
      (item) => item.textContent === label
    )!;

  describe("with a mouse", () => {
    beforeEach(() => usePointer(false));

    it("opens Trix's file dialog, with no menu", async () => {
      const attach = await renderComposer();
      await tap(attach);

      expect(menu()).toBeNull();
      expect(clicked).toHaveLength(1);
      expect(clicked[0].type).toBe("file");
      expect(clicked[0].multiple).toBe(true);
      expect(clicked[0].accept).toBe("");
      expect(clicked[0].hasAttribute("data-attach-input")).toBe(false);
    });
  });

  describe("on a touch screen", () => {
    beforeEach(() => usePointer(true));

    it("opens a menu of Photos & videos, Camera and File instead", async () => {
      const attach = await renderComposer();
      await tap(attach);

      expect(clicked).toHaveLength(0);
      expect(
        [...menu()!.querySelectorAll("[role='menuitem']")].map(
          (item) => item.textContent
        )
      ).toEqual(["Photos & videos", "Camera", "File"]);
      expect(attach.getAttribute("aria-haspopup")).toBe("menu");
      expect(attach.getAttribute("aria-expanded")).toBe("true");
    });

    it.each([
      ["Photos & videos", "image/*,video/*", true, null],
      ["Camera", "image/*", false, "environment"],
      ["File", "", true, null],
    ])(
      "%s opens a file input with accept %p",
      async (label, accept, multiple, capture) => {
        const attach = await renderComposer();
        await tap(attach);
        await act(async () => menuItem(label).click());

        expect(menu()).toBeNull();
        expect(attach.getAttribute("aria-expanded")).toBe("false");
        expect(clicked).toHaveLength(1);
        expect(clicked[0].type).toBe("file");
        expect(clicked[0].accept).toBe(accept);
        expect(clicked[0].multiple).toBe(multiple);
        expect(clicked[0].getAttribute("capture")).toBe(capture);
      }
    );

    it("inserts the picked files into the editor, a GIF as it is", async () => {
      const attach = await renderComposer();
      const editor = container.querySelector<TrixEditorElement>("trix-editor")!;
      const insertFiles = jest
        .spyOn(editor.editor!, "insertFiles")
        .mockImplementation(() => {});

      await tap(attach);
      await act(async () => menuItem("Photos & videos").click());
      const input = clicked[0];
      const gif = new File(["GIF89a"], "party.gif", { type: "image/gif" });
      const photo = new File(["png"], "photo.png", { type: "image/png" });
      Object.defineProperty(input, "files", { value: [gif, photo] });
      await act(async () => {
        input.dispatchEvent(new Event("change", { bubbles: true }));
      });

      expect(insertFiles).toHaveBeenCalledTimes(1);
      expect(insertFiles.mock.calls[0][0]).toEqual([gif, photo]);
    });

    it("closes on a second tap, Escape, or a tap outside", async () => {
      const attach = await renderComposer();

      await tap(attach);
      expect(menu()).not.toBeNull();
      await tap(attach);
      expect(menu()).toBeNull();

      await tap(attach);
      await act(async () => {
        document.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", bubbles: true })
        );
      });
      expect(menu()).toBeNull();

      await tap(attach);
      await act(async () => {
        document.body.dispatchEvent(
          new MouseEvent("mousedown", { bubbles: true })
        );
      });
      expect(menu()).toBeNull();
      expect(clicked).toHaveLength(0);
    });
  });
});
