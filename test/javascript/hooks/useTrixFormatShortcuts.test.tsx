/**
 * Slack's formatting keys in the composer (PCORE-927): Cmd/Ctrl+Shift+X
 * strikethrough, C inline code, 8 bulleted list, 7 numbered list, 9 quote,
 * and U opens the link popover. Cmd/Ctrl+U without Shift uploads a file
 * (PCORE-941). Cmd+Option+Shift+C or Ctrl+Alt+Shift+C makes a code block
 * (PCORE-970).
 */
import { act, useRef } from "react";
import { createRoot, Root } from "react-dom/client";
import { useTrixShortcuts } from "../../../app/javascript/react/lib/hooks/useTrixShortcuts";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";

const mockShowLinkPopover = jest.fn();
jest.mock("../../../app/javascript/react/lib/utils/trixLinkPopover", () => ({
  captureLinkInfo: () => ({ href: null, selectedText: "" }),
  showLinkPopover: (...args: unknown[]) => mockShowLinkPopover(...args),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Just the attribute bookkeeping of a Trix editor
const fakeEditor = () => {
  const active = new Set<string>();
  return {
    active,
    getDocument: () => ({ toString: () => "\n" }),
    getSelectedRange: () => [0, 0],
    attributeIsActive: (name: string) => active.has(name),
    activateAttribute: jest.fn((name: string) => active.add(name)),
    deactivateAttribute: jest.fn((name: string) => active.delete(name)),
  };
};

let container: HTMLDivElement;
let root: Root;
let editorElement: TrixEditorElement;
let editor: ReturnType<typeof fakeEditor>;

const onAttachFiles = jest.fn();

const Harness = ({ element }: { element: TrixEditorElement }) => {
  const ref = useRef<TrixEditorElement | null>(element);
  useTrixShortcuts({ editorRef: ref, onSubmit: jest.fn(), onAttachFiles });
  return null;
};

const press = (init: KeyboardEventInit) => {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  editorElement.dispatchEvent(event);
  return event;
};

beforeEach(() => {
  container = document.createElement("div");
  container.innerHTML = `
    <trix-toolbar>
      <button class="trix-button--icon-link" data-trix-attribute="href"></button>
    </trix-toolbar>
    <trix-editor contenteditable="true"></trix-editor>`;
  document.body.appendChild(container);
  editorElement = container.querySelector("trix-editor") as TrixEditorElement;
  editor = fakeEditor();
  (editorElement as unknown as { editor: unknown }).editor = editor;
  root = createRoot(document.createElement("div"));
  act(() => root.render(<Harness element={editorElement} />));
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  mockShowLinkPopover.mockReset();
  onAttachFiles.mockReset();
});

describe.each([
  ["KeyX", "strike", "X"],
  ["KeyC", "inlineCode", "C"],
  ["Digit8", "bullet", "*"],
  ["Digit7", "number", "&"],
  ["Digit9", "quote", "("],
])("Ctrl/Cmd+Shift+%s", (code, attribute, key) => {
  it(`toggles ${attribute} with Ctrl`, () => {
    const event = press({ code, key, ctrlKey: true, shiftKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.attributeIsActive(attribute)).toBe(true);

    press({ code, key, ctrlKey: true, shiftKey: true });
    expect(editor.attributeIsActive(attribute)).toBe(false);
  });

  it(`toggles ${attribute} with Cmd`, () => {
    press({ code, key, metaKey: true, shiftKey: true });
    expect(editor.attributeIsActive(attribute)).toBe(true);
  });

  it("leaves Shift alone, Alt and no Shift to others", () => {
    expect(press({ code, key, shiftKey: true }).defaultPrevented).toBe(false);
    // With Alt too, C is the code block (below)
    if (code !== "KeyC") {
      expect(
        press({ code, key, ctrlKey: true, shiftKey: true, altKey: true })
          .defaultPrevented
      ).toBe(false);
    }
    expect(press({ code, key: key.toLowerCase(), ctrlKey: true }).defaultPrevented).toBe(false);
    expect(editor.activateAttribute).not.toHaveBeenCalled();
  });
});

it("goes by the key's place, so Shift+7 that types '/' on a German layout still works", () => {
  press({ code: "Digit7", key: "/", ctrlKey: true, shiftKey: true });
  expect(editor.attributeIsActive("number")).toBe(true);
});

it("Ctrl/Cmd+Shift+U opens the link popover from the toolbar's link button", () => {
  const event = press({ code: "KeyU", key: "U", metaKey: true, shiftKey: true });
  expect(event.defaultPrevented).toBe(true);
  expect(mockShowLinkPopover).toHaveBeenCalledTimes(1);
  const [element, button, toolbar] = mockShowLinkPopover.mock.calls[0];
  expect(element).toBe(editorElement);
  expect(button).toBe(container.querySelector("[data-trix-attribute='href']"));
  expect(toolbar).toBe(container.querySelector("trix-toolbar"));
});

it("passes other Ctrl/Cmd+Shift keys through, like the navigation ones", () => {
  for (const code of ["KeyK", "KeyA", "KeyZ"]) {
    expect(
      press({ code, key: code.slice(3), ctrlKey: true, shiftKey: true })
        .defaultPrevented
    ).toBe(false);
  }
  expect(editor.activateAttribute).not.toHaveBeenCalled();
  expect(mockShowLinkPopover).not.toHaveBeenCalled();
});

describe("Ctrl/Cmd+U", () => {
  it.each([["Ctrl", { ctrlKey: true }], ["Cmd", { metaKey: true }]])(
    "with %s opens the file chooser, not Chrome's view source",
    (_name, modifier) => {
      const event = press({ code: "KeyU", key: "u", ...modifier });
      expect(event.defaultPrevented).toBe(true);
      expect(onAttachFiles).toHaveBeenCalledTimes(1);
      expect(mockShowLinkPopover).not.toHaveBeenCalled();
    }
  );

  it("with Shift still adds a link", () => {
    press({ code: "KeyU", key: "U", ctrlKey: true, shiftKey: true });
    expect(mockShowLinkPopover).toHaveBeenCalledTimes(1);
    expect(onAttachFiles).not.toHaveBeenCalled();
  });

  it("leaves U alone, and Alt+U to others", () => {
    expect(press({ code: "KeyU", key: "u" }).defaultPrevented).toBe(false);
    expect(
      press({ code: "KeyU", key: "u", ctrlKey: true, altKey: true })
        .defaultPrevented
    ).toBe(false);
    expect(onAttachFiles).not.toHaveBeenCalled();
  });
});

describe("Cmd+Option+Shift+C / Ctrl+Alt+Shift+C", () => {
  it("toggles the code block with Cmd, whatever Option makes the key type", () => {
    const event = press({
      code: "KeyC",
      key: "Ç",
      metaKey: true,
      altKey: true,
      shiftKey: true,
    });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.attributeIsActive("code")).toBe(true);
    expect(editor.attributeIsActive("inlineCode")).toBe(false);

    press({ code: "KeyC", key: "Ç", metaKey: true, altKey: true, shiftKey: true });
    expect(editor.attributeIsActive("code")).toBe(false);
  });

  it("toggles the code block with Ctrl+Alt when the key types C", () => {
    const event = press({
      code: "KeyC",
      key: "C",
      ctrlKey: true,
      altKey: true,
      shiftKey: true,
    });
    expect(event.defaultPrevented).toBe(true);
    expect(editor.attributeIsActive("code")).toBe(true);
  });

  it("leaves AltGr+Shift+C that types a letter, and other combos, alone", () => {
    // Polish AltGr+Shift+C types Ć
    expect(
      press({ code: "KeyC", key: "Ć", ctrlKey: true, altKey: true, shiftKey: true })
        .defaultPrevented
    ).toBe(false);
    expect(
      press({ code: "KeyC", key: "Ç", altKey: true, shiftKey: true }).defaultPrevented
    ).toBe(false);
    expect(
      press({ code: "KeyC", key: "ç", metaKey: true, altKey: true }).defaultPrevented
    ).toBe(false);
    expect(editor.activateAttribute).not.toHaveBeenCalled();
  });

  it("leaves Cmd/Ctrl+Shift+C as inline code", () => {
    press({ code: "KeyC", key: "C", ctrlKey: true, shiftKey: true });
    expect(editor.attributeIsActive("inlineCode")).toBe(true);
    expect(editor.attributeIsActive("code")).toBe(false);
  });
});
