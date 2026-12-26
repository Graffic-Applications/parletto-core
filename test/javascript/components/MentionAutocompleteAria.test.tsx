/**
 * The @mention suggestion list was a plain div, so screen readers
 * were not told that suggestions existed or which one was highlighted. It is
 * now a listbox of options, and the composer points at it (aria-controls) and
 * at the highlighted option (aria-activedescendant) while it is open.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import { optionText } from "../support/optionText";

// Trix does not run in jsdom. The other editor hooks are stubbed; the real
// useMentionAutocomplete runs against a fake Trix editor object.
const mockEditorRef = { current: null as HTMLElement | null };

jest.mock("../../../app/javascript/react/lib/hooks", () => ({
  useSlashCommandAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useSlashCommandAutocomplete"
  ).useSlashCommandAutocomplete,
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
  useMentionAutocomplete: jest.requireActual(
    "../../../app/javascript/react/lib/hooks/useMentionAutocomplete"
  ).useMentionAutocomplete,
  useTrixShortcuts: jest.fn(),
  useTrixMarkdownShortcuts: jest.fn(),
  useTrixRichContent: jest.fn(),
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const members = [
  { id: 7, name: "Ben Invitee", email: "ben@example.com" },
  { id: 9, name: "Benedikt Other", email: "benedikt@example.com" },
];

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("mention autocomplete accessibility", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;

  beforeEach(() => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(members),
    });
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    text = "";
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
    mockEditorRef.current = null;
  });

  const editor = () => container.querySelector("trix-editor") as HTMLElement;
  const listbox = () => document.querySelector<HTMLElement>('[role="listbox"]');
  const options = () =>
    Array.from(listbox()!.querySelectorAll<HTMLElement>('[role="option"]'));
  const selected = () =>
    options().filter((o) => o.getAttribute("aria-selected") === "true");

  const renderEditor = async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider
          client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
        >
          <TrixEditor
            inputId="message_body_1"
            inputName="message[body]"
            ariaLabel="Message #General"
            mentionMembersUrl="/members"
            uploadUrl="/u"
            deleteUrl="/d"
          />
        </QueryClientProvider>
      );
    });

    // Stand in for Trix: the hook reads the document text and the cursor.
    Object.assign(editor(), {
      editor: {
        getDocument: () => ({ toString: () => text }),
        getSelectedRange: () => [text.length, text.length],
      },
    });
    await act(async () => {
      editor().dispatchEvent(new Event("trix-initialize"));
      await wait(150);
    });
  };

  const type = async (value: string) => {
    text = value;
    await act(async () => {
      editor().dispatchEvent(new Event("trix-change"));
    });
  };

  const press = async (key: string) => {
    await act(async () => {
      editor().dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })
      );
    });
  };

  it("exposes the suggestions as a listbox the editor controls", async () => {
    await renderEditor();
    expect(listbox()).toBeNull();
    expect(editor().hasAttribute("aria-expanded")).toBe(false);

    await type("@Ben");

    const list = listbox()!;
    expect(list).not.toBeNull();
    expect(list.getAttribute("aria-label")).toBe("Mention suggestions");
    expect(options().map(optionText)).toEqual([
      "Ben Invitee",
      "Benedikt Other",
    ]);
    expect(new Set(options().map((o) => o.id)).size).toBe(2);

    expect(editor().getAttribute("aria-expanded")).toBe("true");
    expect(editor().getAttribute("aria-controls")).toBe(list.id);
    expect(editor().getAttribute("aria-label")).toBe("Message #General");

    expect(selected()).toEqual([options()[0]]);
    expect(options()[1].getAttribute("aria-selected")).toBe("false");
    expect(editor().getAttribute("aria-activedescendant")).toBe(options()[0].id);
  });

  it("moves the selection on ArrowDown and keeps the editor pointing at it", async () => {
    await renderEditor();
    await type("@Ben");
    const firstId = options()[0].id;

    await press("ArrowDown");

    expect(selected()).toEqual([options()[1]]);
    expect(editor().getAttribute("aria-activedescendant")).toBe(options()[1].id);
    expect(options()[1].id).not.toBe(firstId);
    // Option ids are stable across re-renders.
    expect(options()[0].id).toBe(firstId);

    await press("ArrowUp");
    expect(editor().getAttribute("aria-activedescendant")).toBe(firstId);
  });

  it("clears the combobox attributes when the list closes", async () => {
    await renderEditor();
    await type("@Ben");
    expect(editor().getAttribute("aria-expanded")).toBe("true");

    await press("Escape");

    expect(listbox()).toBeNull();
    expect(editor().hasAttribute("aria-expanded")).toBe(false);
    expect(editor().hasAttribute("aria-controls")).toBe(false);
    expect(editor().hasAttribute("aria-activedescendant")).toBe(false);
    expect(editor().getAttribute("aria-label")).toBe("Message #General");
  });
});
