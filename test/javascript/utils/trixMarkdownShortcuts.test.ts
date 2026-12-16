/**
 * PCORE-584: "```", "1. ", "* " and "- " typed at the start of a line start a
 * code block, numbered list or bulleted list; PCORE-641: "> " starts a quote.
 */
import {
  applyMarkdownShortcut,
  attachMarkdownShortcutListener,
  findMarkdownShortcut,
} from "../../../app/javascript/react/lib/utils/trixMarkdownShortcuts";

/** Minimal Trix stand-in: plain text, a caret, and the block attributes set. */
function fakeEditor(initialText = "") {
  let text = initialText;
  let selection: [number, number] = [text.length, text.length];
  const calls: string[] = [];
  const active = new Set<string>();
  const editor = {
    getDocument: () => ({ toString: () => `${text}\n` }),
    getSelectedRange: () => selection,
    setSelectedRange: (range: [number, number]) => {
      selection = range;
    },
    insertString: (value: string) => {
      text = text.slice(0, selection[0]) + value + text.slice(selection[1]);
      const end = selection[0] + value.length;
      selection = [end, end];
    },
    insertAttachment: () => {},
    insertLineBreak: () => {},
    loadHTML: () => {},
    deleteInDirection: () => {
      calls.push(`delete ${selection[0]}-${selection[1]}`);
      text = text.slice(0, selection[0]) + text.slice(selection[1]);
      selection = [selection[0], selection[0]];
    },
    recordUndoEntry: (description: string) => {
      calls.push(`undo entry ${description} at ${JSON.stringify(text)}`);
    },
    activateAttribute: (name: string) => {
      calls.push(`activate ${name}`);
      active.add(name);
    },
    attributeIsActive: (name: string) => active.has(name),
  };
  const element = document.createElement("trix-editor");
  Object.assign(element, { editor });
  return { element, editor, calls, active, text: () => text };
}

/** Type like Trix does: beforeinput, the insertion, then trix-change. */
function type(
  fake: ReturnType<typeof fakeEditor>,
  value: string,
  inputType = "insertText"
) {
  fake.element.dispatchEvent(
    new InputEvent("beforeinput", { inputType, data: value, cancelable: true })
  );
  fake.editor.insertString(value);
  fake.element.dispatchEvent(new Event("trix-change"));
}

const flush = () => new Promise((resolve) => queueMicrotask(() => resolve(null)));

describe("findMarkdownShortcut", () => {
  it.each([
    ["```", "code", [0, 3]],
    ["1. ", "number", [0, 3]],
    ["* ", "bullet", [0, 2]],
    ["- ", "bullet", [0, 2]],
    ["> ", "quote", [0, 2]],
  ])("%p at the start of the message starts %s", (marker, attribute, range) => {
    expect(findMarkdownShortcut(`${marker}\n`, marker.length)).toEqual({
      attribute,
      range,
    });
  });

  it("finds a marker at the start of a later line", () => {
    const text = "plain\n- \n";
    expect(findMarkdownShortcut(text, 8)).toEqual({
      attribute: "bullet",
      range: [6, 8],
    });
  });

  it.each([
    ["see 1. ", 7],
    ["a * ", 4],
    ["a - ", 4],
    ["a > ", 4],
    [">", 1],
    [">> ", 3],
    ["x```", 4],
    [" - ", 3],
    ["2. ", 3],
    ["1.", 2],
    ["-", 1],
    ["", 0],
  ])("leaves %p alone", (text, caret) => {
    expect(findMarkdownShortcut(`${text}\n`, caret)).toBeNull();
  });

  it("counts a marker typed in the same change as the text after it", () => {
    expect(findMarkdownShortcut("1. ab\n", 5, 0)).toEqual({
      attribute: "number",
      range: [0, 3],
    });
  });

  it("ignores a marker that was already there before the typing", () => {
    expect(findMarkdownShortcut("1. ab\n", 5, 4)).toBeNull();
  });
});

describe("applyMarkdownShortcut", () => {
  it("records an undo entry with the marker, removes it, then formats", () => {
    const fake = fakeEditor("1. ab");
    applyMarkdownShortcut(fake.editor, { attribute: "number", range: [0, 3] }, 5);

    expect(fake.calls).toEqual([
      'undo entry Markdown shortcut at "1. ab"',
      "delete 0-3",
      "activate number",
    ]);
    expect(fake.text()).toBe("ab");
    expect(fake.editor.getSelectedRange()).toEqual([2, 2]);
  });
});

describe("attachMarkdownShortcutListener", () => {
  it("converts each marker as it is typed", async () => {
    for (const [keys, attribute] of [
      [["`", "`", "`"], "code"],
      [["1", ".", " "], "number"],
      [["*", " "], "bullet"],
      [["-", " "], "bullet"],
      [[">", " "], "quote"],
    ] as const) {
      const fake = fakeEditor();
      attachMarkdownShortcutListener(fake.element);
      for (const key of keys) {
        type(fake, key);
        await flush();
      }
      expect(fake.text()).toBe("");
      expect([...fake.active]).toEqual([attribute]);
    }
  });

  it("works with phone keyboard composition input", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    type(fake, "-", "insertCompositionText");
    type(fake, " ", "insertCompositionText");
    await flush();
    expect([...fake.active]).toEqual(["bullet"]);
  });

  it("leaves a mid-line marker alone", async () => {
    const fake = fakeEditor("see");
    attachMarkdownShortcutListener(fake.element);
    for (const key of [" ", "1", ".", " "]) type(fake, key);
    await flush();
    expect(fake.text()).toBe("see 1. ");
    expect(fake.active.size).toBe(0);
  });

  it("leaves a mid-line quote marker alone", async () => {
    const fake = fakeEditor("a");
    attachMarkdownShortcutListener(fake.element);
    for (const key of [" ", ">", " "]) type(fake, key);
    await flush();
    expect(fake.text()).toBe("a > ");
    expect(fake.active.size).toBe(0);
  });

  it("does not convert inside an existing quote", async () => {
    const fake = fakeEditor();
    fake.active.add("quote");
    attachMarkdownShortcutListener(fake.element);
    type(fake, ">");
    type(fake, " ");
    await flush();
    expect(fake.text()).toBe("> ");
    expect([...fake.active]).toEqual(["quote"]);
  });

  it("records the typed quote marker for undo before removing it", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    type(fake, ">");
    type(fake, " ");
    await flush();
    expect(fake.calls).toEqual([
      'undo entry Markdown shortcut at "> "',
      "delete 0-2",
      "activate quote",
    ]);

    const undo = new InputEvent("beforeinput", {
      inputType: "historyUndo",
      cancelable: true,
    });
    fake.element.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(true);
  });

  it("does not convert a pasted marker", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    type(fake, "- item", "insertFromPaste");
    await flush();
    expect(fake.text()).toBe("- item");
    expect(fake.active.size).toBe(0);
  });

  it("does not convert inside a list or code block", async () => {
    const fake = fakeEditor();
    fake.active.add("code");
    attachMarkdownShortcutListener(fake.element);
    type(fake, "-");
    type(fake, " ");
    await flush();
    expect(fake.text()).toBe("- ");
    expect([...fake.active]).toEqual(["code"]);
  });

  it("cancels the browser's own undo right after a conversion, after Trix saw it", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    let trixSawItCancelled: boolean | null = null;
    // Stands in for Trix's handler, registered before ours in the real editor
    fake.element.addEventListener("beforeinput", (event) => {
      if ((event as InputEvent).inputType === "historyUndo") {
        trixSawItCancelled = event.defaultPrevented;
      }
    });
    type(fake, "*");
    type(fake, " ");
    await flush();

    const undo = new InputEvent("beforeinput", {
      inputType: "historyUndo",
      cancelable: true,
    });
    fake.element.dispatchEvent(undo);
    expect(trixSawItCancelled).toBe(false);
    expect(undo.defaultPrevented).toBe(true);

    // Only that one undo
    const nextUndo = new InputEvent("beforeinput", {
      inputType: "historyUndo",
      cancelable: true,
    });
    fake.element.dispatchEvent(nextUndo);
    expect(nextUndo.defaultPrevented).toBe(false);
  });

  it("stops listening once detached", async () => {
    const fake = fakeEditor();
    const detach = attachMarkdownShortcutListener(fake.element);
    detach();
    type(fake, "-");
    type(fake, " ");
    await flush();
    expect(fake.text()).toBe("- ");
  });
});
