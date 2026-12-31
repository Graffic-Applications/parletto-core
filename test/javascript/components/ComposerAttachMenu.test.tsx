/**
 * On Android the attach button opened the Files app (PCORE-618): Trix's file
 * input has no accept, so Chrome and the app's web view hand it to the
 * generic document picker. On touch devices the button now opens a menu:
 * Photos & videos (the Android Photo Picker), Camera and File. With a mouse
 * it opens Slack's "+" menu (PCORE-913): Upload from your computer, the
 * recorders, and Create: Poll, Remind me, Document. Both menus have the
 * Create group. Runs the real Trix and the real toolbar setup. Cmd/Ctrl+U
 * opens the same file chooser as Upload from your computer (PCORE-941).
 */
import { act, type ComponentProps } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

// /remind's dialog state, as the real hook keeps it
jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { useCallback, useState } = require("react");
  return {
    useSlashCommands: () => {
      const [reminder, setReminder] = useState(null);
      return {
        commands: [],
        intercept: undefined,
        reminder,
        closeReminder: useCallback(() => setReminder(null), []),
        openReminder: useCallback(
          () => setReminder({ text: "", at: null }),
          []
        ),
      };
    },
  };
});

jest.mock("../../../app/javascript/react/components/messages/SlashRemindDialog", () => ({
  SlashRemindDialog: ({ reminder }: { reminder: { text: string } | null }) =>
    reminder ? <div role="dialog" aria-label="Remind me" /> : null,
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
    useTrixShortcuts: jest.requireActual(
      "../../../app/javascript/react/lib/hooks/useTrixShortcuts"
    ).useTrixShortcuts,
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
  CreatePollDialog: ({ isOpen }: { isOpen: boolean }) =>
    isOpen ? <div role="dialog" aria-label="Create poll" /> : null,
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

  const renderComposer = async (
    props: Partial<ComponentProps<typeof MessageForm>> = {}
  ) => {
    await act(async () => {
      root.render(
        <MessageForm
          channelId={7}
          organizationId={1}
          userId={2}
          ariaLabel="Message #general"
          {...props}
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

  const menuItems = () =>
    [...menu()!.querySelectorAll("[role='menuitem']")].map(
      (item) => item.textContent
    );

  const dialog = (label: string) =>
    document.body.querySelector(`[role='dialog'][aria-label='${label}']`);

  const keyDown = async (target: Element, key: string) => {
    await act(async () => {
      target.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
      );
    });
  };

  // Cmd/Ctrl+U in the editor
  const pressUpload = async (modifier: KeyboardEventInit) => {
    const editor = container.querySelector("trix-editor")!;
    const event = new KeyboardEvent("keydown", {
      code: "KeyU",
      key: "u",
      bubbles: true,
      cancelable: true,
      ...modifier,
    });
    await act(async () => {
      editor.dispatchEvent(event);
    });
    return event;
  };

  const menuItem = (label: string) =>
    [...menu()!.querySelectorAll<HTMLButtonElement>("[role='menuitem']")].find(
      (item) => item.textContent === label
    )!;

  describe("with a mouse", () => {
    beforeEach(() => usePointer(false));

    it("opens Slack's menu: Upload from your computer, then Create", async () => {
      const attach = await renderComposer({ onNewDocument: jest.fn() });
      // In the tab order, unlike Trix's other buttons
      expect(attach.tabIndex).toBe(0);
      expect(attach.getAttribute("aria-haspopup")).toBe("menu");

      await tap(attach);

      expect(clicked).toHaveLength(0);
      // jsdom has no MediaRecorder: no recorders
      expect(menuItems()).toEqual([
        "Upload from your computer",
        "Poll",
        "Remind me",
        "Document",
      ]);
      expect(menu()!.querySelector("[role='group']")?.textContent).toMatch(
        /^Create/
      );
      expect(attach.getAttribute("aria-expanded")).toBe("true");
    });

    it("Upload from your computer opens the file dialog, any file, several", async () => {
      const attach = await renderComposer();
      const editor = container.querySelector<TrixEditorElement>("trix-editor")!;
      const insertFiles = jest
        .spyOn(editor.editor!, "insertFiles")
        .mockImplementation(() => {});
      await tap(attach);
      await act(async () => menuItem("Upload from your computer").click());

      expect(menu()).toBeNull();
      expect(clicked).toHaveLength(1);
      expect(clicked[0].type).toBe("file");
      expect(clicked[0].multiple).toBe(true);
      expect(clicked[0].accept).toBe("");
      expect(clicked[0].getAttribute("data-attach-input")).toBe("upload");

      const file = new File(["pdf"], "plan.pdf", { type: "application/pdf" });
      Object.defineProperty(clicked[0], "files", { value: [file] });
      await act(async () => {
        clicked[0].dispatchEvent(new Event("change", { bubbles: true }));
      });
      expect(insertFiles.mock.calls[0][0]).toEqual([file]);
    });

    it("Poll opens the poll dialog", async () => {
      const attach = await renderComposer();
      await tap(attach);
      expect(dialog("Create poll")).toBeNull();
      await act(async () => menuItem("Poll").click());

      expect(menu()).toBeNull();
      expect(dialog("Create poll")).not.toBeNull();
    });

    it("Remind me opens the Remind me dialog, as /remind does", async () => {
      const attach = await renderComposer();
      await tap(attach);
      await act(async () => menuItem("Remind me").click());

      expect(menu()).toBeNull();
      expect(dialog("Remind me")).not.toBeNull();
    });

    it("Document makes a new document in the channel", async () => {
      const onNewDocument = jest.fn();
      const attach = await renderComposer({ onNewDocument });
      await tap(attach);
      await act(async () => menuItem("Document").click());

      expect(menu()).toBeNull();
      expect(onNewDocument).toHaveBeenCalledTimes(1);
    });

    it("has no Document where the channel has no docs", async () => {
      const attach = await renderComposer();
      await tap(attach);

      expect(menuItems()).not.toContain("Document");
      expect(menuItems()).toContain("Poll");
    });

    it("offers no Create group in an archived channel", async () => {
      await renderComposer({ channelArchived: true, onNewDocument: jest.fn() });
      expect(menu()).toBeNull();
      const attach = container.querySelector<HTMLButtonElement>(
        ".trix-button--icon-attach"
      );
      if (attach) await tap(attach);
      expect(menu()).toBeNull();
    });

    it("is driven by the keyboard: arrows move, Escape goes back to the editor", async () => {
      const attach = await renderComposer({ onNewDocument: jest.fn() });
      await tap(attach);

      expect(document.activeElement).toBe(menuItem("Upload from your computer"));
      await keyDown(document.activeElement!, "ArrowDown");
      expect(document.activeElement).toBe(menuItem("Poll"));
      await keyDown(document.activeElement!, "End");
      expect(document.activeElement).toBe(menuItem("Document"));
      await keyDown(document.activeElement!, "ArrowDown");
      expect(document.activeElement).toBe(menuItem("Upload from your computer"));
      await keyDown(document.activeElement!, "ArrowUp");
      expect(document.activeElement).toBe(menuItem("Document"));

      await keyDown(document.activeElement!, "Escape");
      expect(menu()).toBeNull();
      expect(document.activeElement).toBe(
        container.querySelector("trix-editor")
      );
    });

    it.each([["Ctrl", { ctrlKey: true }], ["Cmd", { metaKey: true }]])(
      "%s+U opens the file dialog, any file, several, and inserts the picks",
      async (_name, modifier) => {
        await renderComposer({ onNewDocument: jest.fn() });
        const editor = container.querySelector<TrixEditorElement>("trix-editor")!;
        const insertFiles = jest
          .spyOn(editor.editor!, "insertFiles")
          .mockImplementation(() => {});

        const event = await pressUpload(modifier);

        // Chrome's view source stays shut
        expect(event.defaultPrevented).toBe(true);
        expect(menu()).toBeNull();
        expect(clicked).toHaveLength(1);
        expect(clicked[0].type).toBe("file");
        expect(clicked[0].multiple).toBe(true);
        expect(clicked[0].accept).toBe("");

        const file = new File(["pdf"], "plan.pdf", { type: "application/pdf" });
        Object.defineProperty(clicked[0], "files", { value: [file] });
        await act(async () => {
          clicked[0].dispatchEvent(new Event("change", { bubbles: true }));
        });
        expect(insertFiles.mock.calls[0][0]).toEqual([file]);
      }
    );

    it("Ctrl+U closes an open menu and opens Upload from your computer's dialog", async () => {
      const attach = await renderComposer();
      await tap(attach);
      expect(menu()).not.toBeNull();
      (container.querySelector("trix-editor") as HTMLElement).focus();

      await pressUpload({ ctrlKey: true });

      expect(menu()).toBeNull();
      expect(clicked).toHaveLength(1);
      expect(clicked[0].getAttribute("data-attach-input")).toBe("upload");
    });

    it("Ctrl+Shift+U adds a link, not a file", async () => {
      await renderComposer();
      await pressUpload({ ctrlKey: true, shiftKey: true, key: "U" });
      expect(clicked).toHaveLength(0);
    });
  });

  describe("on a touch screen", () => {
    beforeEach(() => usePointer(true));

    it("opens a menu of Photos & videos, Camera and File, then Create", async () => {
      const attach = await renderComposer({ onNewDocument: jest.fn() });
      await tap(attach);

      expect(clicked).toHaveLength(0);
      expect(menuItems()).toEqual([
        "Photos & videos",
        "Camera",
        "File",
        "Poll",
        "Remind me",
        "Document",
      ]);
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

    it("Poll and Remind me open the same dialogs as with a mouse", async () => {
      const attach = await renderComposer();
      await tap(attach);
      await act(async () => menuItem("Poll").click());
      expect(dialog("Create poll")).not.toBeNull();

      await tap(attach);
      await act(async () => menuItem("Remind me").click());
      expect(dialog("Remind me")).not.toBeNull();
    });

    it("leaves focus in the editor, so the keyboard stays up", async () => {
      const attach = await renderComposer();
      await tap(attach);
      expect(menu()!.contains(document.activeElement)).toBe(false);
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

    it("Ctrl+U opens File's chooser", async () => {
      await renderComposer();
      await pressUpload({ ctrlKey: true });
      expect(clicked).toHaveLength(1);
      expect(clicked[0].getAttribute("data-attach-input")).toBe("file");
      expect(clicked[0].accept).toBe("");
    });
  });
});
