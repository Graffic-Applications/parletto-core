/**
 * ":" and two characters in the composer list the matching emoji
 * (PCORE-717), the organization's custom emoji first, in the mention list's
 * listbox. Arrows move, Enter, Tab or a tap replaces ":query" with the emoji,
 * and with nothing matching there is no list, so Enter still sends.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";

// Trix does not run in jsdom. The other editor hooks are stubbed; the real
// useEmojiAutocomplete runs against a fake Trix editor object.
const mockEditorRef = { current: null as HTMLElement | null };

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: () => ({
    isOpen: false,
    filteredCommands: [],
    selectedIndex: 0,
    position: null,
    selectCommand: jest.fn(),
    close: jest.fn(),
  }),
  useTrixEditor: () => ({ editorRef: mockEditorRef, loadContent: jest.fn() }),
  useTrixToolbar: () => ({ actionsSlot: null }),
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
    selectedIndex: -1,
    position: null,
    selectMember: jest.fn(),
  }),
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

const mockCustomEmojis = {
  emojis: [{ id: 1, name: "thumbsup_parrot", url: "/uploads/parrot.png" }],
  aliases: [],
  byName: new Map(),
  standardAliases: new Map(),
};
jest.mock("../../../app/javascript/react/contexts/CustomEmojiContext", () => ({
  useCustomEmoji: () => mockCustomEmojis,
}));

// The user's skin tone (PCORE-843); none is the default yellow
let mockSkinTone: string | undefined;
jest.mock("../../../app/javascript/react/contexts/AuthContext", () => ({
  useAuth: () => ({ user: { id: 1, skin_tone: mockSkinTone }, setUser: jest.fn() }),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("emoji suggestions", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;
  let range: [number, number];

  beforeEach(() => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    text = "";
    mockSkinTone = undefined;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mockEditorRef.current = null;
  });

  const editor = () => container.querySelector("trix-editor") as HTMLElement;
  const listbox = () =>
    document.querySelector<HTMLElement>(
      '[role="listbox"][aria-label="Emoji suggestions"]'
    );
  const options = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
  const selected = () =>
    options().find((o) => o.getAttribute("aria-selected") === "true");

  const renderEditor = async () => {
    await act(async () => {
      root.render(
        <TrixEditor
          inputId="message_content_1"
          inputName="message[content]"
          uploadUrl="/u"
          deleteUrl="/d"
        />
      );
    });
    // Focused, so the list takes in the standard emoji when they load
    editor().tabIndex = 0;
    editor().focus();
    // Stand in for Trix: the document text, the caret, and replacing a range
    Object.assign(editor(), {
      editor: {
        getDocument: () => ({ toString: () => text }),
        getSelectedRange: () => range,
        setSelectedRange: (r: [number, number]) => {
          range = r;
        },
        insertString: (value: string) => {
          text = text.slice(0, range[0]) + value + text.slice(range[1]);
          range = [range[0] + value.length, range[0] + value.length];
        },
      },
    });
  };

  const type = async (value: string) => {
    text = `${value}\n`;
    range = [value.length, value.length];
    await act(async () => {
      editor().dispatchEvent(new Event("trix-change"));
    });
    // The standard emoji load on the first ":" (once per page)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  };

  const press = async (key: string) => {
    const event = new KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
    });
    await act(async () => {
      editor().dispatchEvent(event);
    });
    return event;
  };

  it("lists the custom and standard emoji matching :thu, best first", async () => {
    await renderEditor();
    await type("Nice :thu");

    expect(listbox()).not.toBeNull();
    const names = options().map((o) => o.textContent);
    expect(names.slice(0, 3)).toEqual([
      ":thumbsup_parrot:",
      "👍:thumbsup:",
      "👎:thumbsdown:",
    ]);
    expect(options()[0].querySelector("img")?.getAttribute("src")).toBe(
      "/uploads/parrot.png"
    );
    expect(selected()).toBe(options()[0]);
    expect(editor().getAttribute("aria-controls")).toBe(listbox()!.id);
    expect(editor().getAttribute("aria-activedescendant")).toBe(selected()!.id);
  });

  it("opens only after two characters", async () => {
    await renderEditor();
    await type("Nice :t");
    expect(listbox()).toBeNull();
    await type("at 10:30");
    expect(listbox()).toBeNull();
  });

  it("puts the standard emoji in place of :thu on Enter, without sending", async () => {
    await renderEditor();
    await type("Nice :thu");
    await press("ArrowDown");
    expect(selected()?.textContent).toBe("👍:thumbsup:");

    const enter = await press("Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(text).toBe("Nice 👍 \n");
    // Trix counts UTF-16 units, as JS strings do: 👍 is two
    expect(range).toEqual([8, 8]);
    await act(async () => {
      editor().dispatchEvent(new Event("trix-change"));
    });
    expect(listbox()).toBeNull();
  });

  it("lists and puts in the user's skin tone for an emoji that takes one", async () => {
    mockSkinTone = "1f3fe";
    await renderEditor();
    await type("Nice :thu");
    await press("ArrowDown");
    expect(selected()?.textContent).toBe("👍🏾:thumbsup:");

    await press("Enter");
    expect(text).toBe("Nice 👍🏾 \n");

    // One with no tones is as it was
    await type(":tada");
    expect(selected()?.textContent).toBe("🎉:tada:");
  });

  it("puts a custom emoji's :name: in on a tap", async () => {
    await renderEditor();
    await type(":thumbsup_p");
    expect(options()).toHaveLength(1);
    await act(async () => {
      options()[0].click();
    });
    expect(text).toBe(":thumbsup_parrot: \n");
  });

  it("closes on Escape and lists nothing for no match, leaving Enter alone", async () => {
    await renderEditor();
    await type(":thu");
    await press("Escape");
    expect(listbox()).toBeNull();

    await type(":zzzzqx");
    expect(listbox()).toBeNull();
    const enter = await press("Enter");
    expect(enter.defaultPrevented).toBe(false);
  });
});
