/**
 * PCORE-584: "```", "1. ", "* " and "- " typed at the start of a line start a
 * code block, numbered list or bulleted list; PCORE-641: "> " starts a quote.
 * PCORE-723: *bold*, _italic_, ~strike~ and `code` format as you type.
 */
import {
  applyInlineShortcut,
  applyMarkdownShortcut,
  attachMarkdownShortcutListener,
  findInlineShortcut,
  findMarkdownShortcut,
} from "../../../app/javascript/react/lib/utils/trixMarkdownShortcuts";

/** Minimal Trix stand-in: plain text, a caret, and the block attributes set. */
function fakeEditor(initialText = "") {
  let text = initialText;
  let selection: [number, number] = [text.length, text.length];
  const calls: string[] = [];
  const active = new Set<string>();
  const editor = {
    getDocument: () => ({
      toString: () => `${text}\n`,
      getCommonAttributesAtRange: ([start]: [number, number]) =>
        codeAt.has(start) ? { inlineCode: true } : {},
    }),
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
      // A collapsed selection deletes the character before it
      if (selection[0] === selection[1] && selection[0] > 0) {
        selection = [selection[0] - 1, selection[1]];
      }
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
    deactivateAttribute: (name: string) => {
      calls.push(`deactivate ${name}`);
    },
    attributeIsActive: (name: string) => active.has(name),
    undo: () => {
      calls.push("undo");
      const entry = undoEntries.pop();
      if (entry) [text, selection] = entry;
      element.dispatchEvent(new Event("trix-change"));
    },
  };
  // Positions already formatted as inline code
  const codeAt = new Set<number>();
  const undoEntries: Array<[string, [number, number]]> = [];
  const record = editor.recordUndoEntry;
  editor.recordUndoEntry = (description: string) => {
    undoEntries.push([text, selection]);
    record(description);
  };
  const element = document.createElement("trix-editor");
  Object.assign(element, { editor });
  return { element, editor, calls, active, codeAt, text: () => text };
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

describe("findInlineShortcut", () => {
  /** The shortcut for `text` typed up to its end, the last character just typed. */
  const find = (text: string, insertStart = text.length - 1) =>
    findInlineShortcut(`${text}\n`, text.length, insertStart);

  it.each([
    ["*hi*", "bold"],
    ["_hi_", "italic"],
    ["~hi~", "strike"],
    ["`hi`", "inlineCode"],
  ])("%p formats as %s", (text, attribute) => {
    expect(find(text)).toEqual({ attribute, open: 0, close: 3 });
  });

  it("finds the span after other text on the line", () => {
    expect(find("say *it loud*")).toEqual({
      attribute: "bold",
      open: 4,
      close: 12,
    });
    expect(find("(*a*")).toEqual({ attribute: "bold", open: 1, close: 3 });
  });

  it("takes a closing marker and a space typed in one change", () => {
    expect(findInlineShortcut("*hi* \n", 5, 3)).toEqual({
      attribute: "bold",
      open: 0,
      close: 3,
    });
  });

  it("takes a closing marker typed in one change with the words after it", () => {
    expect(findInlineShortcut("*hi* there\n", 10, 0)).toEqual({
      attribute: "bold",
      open: 0,
      close: 3,
    });
  });

  it("leaves a marker typed before the space alone", () => {
    // Undone conversion: typing a space after it doesn't convert again
    expect(findInlineShortcut("*hi* \n", 5, 4)).toBeNull();
  });

  it("only looks at the line the closing marker is on", () => {
    expect(find("first\n*second*")).toEqual({
      attribute: "bold",
      open: 6,
      close: 13,
    });
    expect(find("*first\nsecond*")).toBeNull();
  });

  it("can contain other markers", () => {
    expect(find("`a*b_c`")).toEqual({
      attribute: "inlineCode",
      open: 0,
      close: 6,
    });
    expect(find("*a _b c*")).toEqual({ attribute: "bold", open: 0, close: 7 });
  });

  it.each([
    "snake_case_",
    "snake_case_name_",
    "2*3*",
    "a~b~",
    "x`y`",
    "**",
    "__",
    "``",
    "* *",
    "*hi *",
    "* hi*",
    "hi*",
    "*",
    "",
    "*a\uFFFCb*",
    "*hi**",
  ])("leaves %p alone", (text) => {
    expect(find(text)).toBeNull();
  });

  it("leaves a closing marker typed into a word alone", () => {
    // "*hi|there" with "*" typed at the caret
    expect(findInlineShortcut("*hi*there\n", 4, 3)).toBeNull();
  });

  it("ignores a span whose closing marker was already there", () => {
    expect(find("*hi*", 4)).toBeNull();
  });
});

describe("applyInlineShortcut", () => {
  it("records an undo entry, removes both markers, formats the text and stops formatting at the caret", () => {
    const fake = fakeEditor("say *hi*");
    applyInlineShortcut(fake.editor, { attribute: "bold", open: 4, close: 7 }, 8);

    expect(fake.calls).toEqual([
      'undo entry Markdown shortcut at "say *hi*"',
      "delete 7-8",
      "delete 4-5",
      "activate bold",
      "deactivate bold",
    ]);
    expect(fake.text()).toBe("say hi");
    expect(fake.editor.getSelectedRange()).toEqual([6, 6]);
  });
});

describe("attachMarkdownShortcutListener inline", () => {
  it.each([
    ["*", "bold"],
    ["_", "italic"],
    ["~", "strike"],
    ["`", "inlineCode"],
  ])("formats %p spans as they are typed", async (marker, attribute) => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    for (const key of [..."say ", marker, ..."hi", marker]) {
      type(fake, key);
      await flush();
    }
    expect(fake.text()).toBe("say hi");
    expect(fake.calls).toContain(`activate ${attribute}`);
    expect(fake.editor.getSelectedRange()).toEqual([6, 6]);
  });

  it("formats a span typed in one go, as a phone keyboard can commit it", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    type(fake, "*hi* ", "insertCompositionText");
    await flush();
    expect(fake.text()).toBe("hi ");
    expect(fake.calls).toContain("activate bold");
    expect(fake.editor.getSelectedRange()).toEqual([3, 3]);
  });

  it("leaves snake_case and 2*3*4 alone", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    for (const key of "snake_case_name 2*3*4") {
      type(fake, key);
      await flush();
    }
    expect(fake.text()).toBe("snake_case_name 2*3*4");
    expect(fake.calls).toEqual([]);
  });

  it("does not format inside a code block", async () => {
    const fake = fakeEditor("*hi");
    fake.active.add("code");
    attachMarkdownShortcutListener(fake.element);
    type(fake, "*");
    await flush();
    expect(fake.text()).toBe("*hi*");
  });

  it("does not format inside inline code", async () => {
    // "a *hi" is code, the caret at its end
    const fake = fakeEditor("a *hi b");
    for (let i = 0; i < 5; i++) fake.codeAt.add(i);
    fake.editor.setSelectedRange([5, 5]);
    attachMarkdownShortcutListener(fake.element);
    type(fake, "*");
    await flush();
    expect(fake.text()).toBe("a *hi* b");
  });

  it("does not format a pasted span", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    type(fake, "*hi*", "insertFromPaste");
    await flush();
    expect(fake.text()).toBe("*hi*");
  });

  it("Backspace right after the conversion brings back the markers", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    for (const key of "*hi*") {
      type(fake, key);
      await flush();
    }
    expect(fake.text()).toBe("hi");

    const backspace = new InputEvent("beforeinput", {
      inputType: "deleteContentBackward",
      cancelable: true,
    });
    fake.element.dispatchEvent(backspace);
    expect(backspace.defaultPrevented).toBe(true);
    expect(fake.text()).toBe("*hi*");
    expect(fake.editor.getSelectedRange()).toEqual([4, 4]);

    // A space after the restored markers leaves them as text
    type(fake, " ");
    await flush();
    expect(fake.text()).toBe("*hi* ");

    // The next Backspace is a plain one
    const next = new InputEvent("beforeinput", {
      inputType: "deleteContentBackward",
      cancelable: true,
    });
    fake.element.dispatchEvent(next);
    expect(next.defaultPrevented).toBe(false);
  });

  it("Backspace after typing on is a plain one", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    for (const key of "*hi* x") {
      type(fake, key);
      await flush();
    }
    const backspace = new InputEvent("beforeinput", {
      inputType: "deleteContentBackward",
      cancelable: true,
    });
    fake.element.dispatchEvent(backspace);
    expect(backspace.defaultPrevented).toBe(false);
    expect(fake.calls).not.toContain("undo");
  });

  it("cancels the browser's own undo right after the conversion", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    for (const key of "_hi_") {
      type(fake, key);
      await flush();
    }
    const undo = new InputEvent("beforeinput", {
      inputType: "historyUndo",
      cancelable: true,
    });
    fake.element.dispatchEvent(undo);
    expect(undo.defaultPrevented).toBe(true);
  });
});

describe("attachMarkdownShortcutListener emoticons (PCORE-865)", () => {
  const typeEach = async (
    fake: ReturnType<typeof fakeEditor>,
    keys: string
  ) => {
    for (const key of keys) {
      type(fake, key);
      await flush();
    }
  };

  const converting = (initialText = "") => {
    const fake = fakeEditor(initialText);
    attachMarkdownShortcutListener(fake.element, { convertEmoticons: true });
    return fake;
  };

  it("turns :) and a space into 🙂 and a space, the caret after it", async () => {
    const fake = converting();
    await typeEach(fake, "hi :) ");
    expect(fake.text()).toBe("hi 🙂 ");
    expect(fake.editor.getSelectedRange()).toEqual([6, 6]);
    expect(fake.calls[0]).toBe('undo entry Emoticon at "hi :) "');
  });

  it.each([
    [":D ", "😃 "],
    ["<3 ", "❤️ "],
    ["</3 ", "💔 "],
    [";-) ", "😉 "],
    [">:( ", "😠 "],
    [":'( ", "😢 "],
  ])("turns %p into %p", async (typed, expected) => {
    const fake = converting();
    await typeEach(fake, typed);
    expect(fake.text()).toBe(expected);
  });

  it("converts an emoticon and the space after it typed in one change", async () => {
    const fake = converting("ok ");
    type(fake, ":) there", "insertCompositionText");
    await flush();
    expect(fake.text()).toBe("ok 🙂 there");
    expect(fake.editor.getSelectedRange()).toEqual([11, 11]);
  });

  it("converts before a typed line break", async () => {
    const fake = converting();
    await typeEach(fake, "yes :)");
    type(fake, "\n", "insertParagraph");
    await flush();
    expect(fake.text()).toBe("yes 🙂\n");
  });

  it("converts on Enter before the message is sent", () => {
    const fake = converting();
    for (const key of "thanks :)") type(fake, key);
    let textWhenSent: string | null = null;
    // Stands in for useTrixShortcuts, which submits on Enter
    fake.element.addEventListener("keydown", () => {
      textWhenSent = fake.text();
    });
    fake.element.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", cancelable: true })
    );
    expect(textWhenSent).toBe("thanks 🙂");
  });

  it("leaves Enter alone while a suggestion list is open", () => {
    const fake = converting();
    for (const key of ":D") type(fake, key);
    fake.element.setAttribute("data-autocomplete-active", "");
    fake.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    expect(fake.text()).toBe(":D");
  });

  it.each([
    ["in a URL", "see https://example.com "],
    ["in http://", "http:// "],
    ["mid-word", "a:) "],
    ["after a bracket", "f(:) "],
    ["in a time", "at 10:30 "],
    ["after an open backtick", "run `:) "],
    ["not followed by a space", ":)x"],
  ])("leaves an emoticon %s alone", async (_case, typed) => {
    const fake = converting();
    await typeEach(fake, typed);
    expect(fake.text()).toBe(typed);
  });

  it("converts again after a closed code span", async () => {
    const fake = converting();
    fake.codeAt.add(0);
    await typeEach(fake, "`x` :) ");
    expect(fake.text()).toContain("🙂 ");
  });

  it("does not convert in a code block", async () => {
    const fake = converting();
    fake.active.add("code");
    await typeEach(fake, ":) ");
    expect(fake.text()).toBe(":) ");
  });

  it("does not convert inline code", async () => {
    const fake = converting("x ");
    fake.codeAt.add(2);
    fake.codeAt.add(3);
    await typeEach(fake, ":) ");
    expect(fake.text()).toBe("x :) ");
  });

  it("does not convert a pasted emoticon", async () => {
    const fake = converting();
    type(fake, ":) ", "insertFromPaste");
    await flush();
    expect(fake.text()).toBe(":) ");
  });

  it("leaves an emoticon that was already there alone", async () => {
    const fake = converting("old :) ");
    await typeEach(fake, "x ");
    expect(fake.text()).toBe("old :) x ");
  });

  it("undo brings back the typed characters and they stay", async () => {
    const fake = converting();
    await typeEach(fake, ":) ");
    expect(fake.text()).toBe("🙂 ");

    const undo = new InputEvent("beforeinput", {
      inputType: "historyUndo",
      cancelable: true,
    });
    fake.element.dispatchEvent(undo);
    fake.editor.undo();
    await flush();
    expect(undo.defaultPrevented).toBe(true);
    expect(fake.text()).toBe(":) ");
    expect(fake.editor.getSelectedRange()).toEqual([3, 3]);

    await typeEach(fake, "ok ");
    expect(fake.text()).toBe(":) ok ");
  });

  it("does nothing with the setting off", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element, { convertEmoticons: false });
    await typeEach(fake, ":) ");
    type(fake, "\n", "insertParagraph");
    fake.element.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));
    await flush();
    expect(fake.text()).toBe(":) \n");
  });

  it("is off by default", async () => {
    const fake = fakeEditor();
    attachMarkdownShortcutListener(fake.element);
    await typeEach(fake, ":) ");
    expect(fake.text()).toBe(":) ");
  });
});
