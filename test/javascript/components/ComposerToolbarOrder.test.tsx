/**
 * The attach button was first in a channel composer on a phone and last
 * everywhere else (PCORE-459). Every composer now has the same row, with
 * attach directly after link, set up by the one shared toolbar code. Runs the
 * real Trix and the real toolbar setup in the channel, DM, thread reply and
 * edit composers, at desktop and phone width.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { ThreadReplyForm } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm";
import { MessageEditDialog } from "../../../app/javascript/react/components/dialogs/MessageEditDialog";
import type { Message } from "../../../app/javascript/react/types";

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

const message = {
  id: 11,
  content: "<div>Hello</div>",
  channel_id: 7,
} as unknown as Message;

const ThreadComposer = () => (
  <ThreadReplyForm
    channelId={7}
    rootMessageId={11}
    organizationId={1}
    userId={2}
    formRef={{ current: null }}
    repliesContainerRef={{ current: null }}
    onReplyAdded={jest.fn()}
    setReplies={jest.fn()}
  />
);

const composers: [string, () => React.ReactElement][] = [
  [
    "channel",
    () => (
      <MessageForm channelId={7} organizationId={1} userId={2} ariaLabel="Message #general" />
    ),
  ],
  [
    "DM",
    () => (
      <MessageForm
        channelId={7}
        organizationId={1}
        userId={2}
        ariaLabel="Message Alice"
        isDirectMessage
      />
    ),
  ],
  ["thread reply", ThreadComposer],
  [
    "edit",
    () => (
      <MessageEditDialog
        message={message}
        channelId={7}
        organizationId={1}
        isOpen
        onClose={jest.fn()}
      />
    ),
  ],
];

// The formatting buttons, in row order, by their Trix icon class
const EXPECTED_ORDER = ["bold", "italic", "strike", "link", "attach", "code", "bullet-list", "number-list"];
// Below 640px the formatting buttons sit behind one "Aa" button (PCORE-643)
const PHONE_ROW = ["format", "link", "attach"];
const PHONE_MENU = ["bold", "italic", "strike", "code", "bullet-list", "number-list"];

const iconNames = (buttons: Iterable<Element>) =>
  [...buttons].map((button) =>
    [...button.classList]
      .find((name) => name.startsWith("trix-button--icon-"))!
      .replace("trix-button--icon-", "")
  );

const buttonOrder = (toolbar: Element) =>
  iconNames(toolbar.querySelectorAll(".trix-button-row .trix-button"));

const mockMatchMedia = (phone: boolean) =>
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: phone && query.includes("max-width"),
    media: query,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));

const renderToolbar = async (root: Root, Composer: () => React.ReactElement) => {
  await act(async () => {
    root.render(<Composer />);
  });
  // useTrixToolbar sets up the toolbar 50ms after trix-initialize
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 100));
  });
  // The edit dialog renders in a portal, so look in the whole document
  const toolbars = document.querySelectorAll<HTMLElement>("trix-toolbar");
  expect(toolbars).toHaveLength(1);
  return toolbars[0];
};

describe.each([
  ["desktop", false],
  ["phone", true],
])("the composer toolbar on %s", (_width, phone) => {
  let container: HTMLDivElement;
  let root: Root;

  beforeAll(() => {
    // Trix warns that jsdom lacks form-associated features
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    mockMatchMedia(phone);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it.each(composers)("puts attach directly after link in the %s composer", async (_name, Composer) => {
    const toolbar = await renderToolbar(root, Composer);

    const link = toolbar.querySelector(".trix-button--icon-link")!;
    const attach = toolbar.querySelector(".trix-button--icon-attach")!;
    expect(link).not.toBeNull();
    expect(attach).not.toBeNull();
    expect(link.nextElementSibling).toBe(attach);
    expect(attach.getAttribute("data-trix-action")).toBe("attachFiles");
    expect(attach.querySelector("svg")).not.toBeNull();
    if (phone) {
      expect(buttonOrder(toolbar)).toEqual(PHONE_ROW);
      expect(iconNames(toolbar.querySelectorAll(".trix-format-menu .trix-button"))).toEqual(PHONE_MENU);
    } else {
      expect(buttonOrder(toolbar)).toEqual(EXPECTED_ORDER);
      expect(toolbar.querySelector(".trix-format-menu, .trix-button--icon-format")).toBeNull();
    }
  });
});

describe("the Aa text formatting menu on a phone", () => {
  let container: HTMLDivElement;
  let root: Root;
  let toolbar: HTMLElement;
  let toggle: HTMLButtonElement;
  let menu: HTMLElement;
  let mediaListeners: (() => void)[];
  let phone: boolean;

  const ChannelComposer = composers[0][1];
  const click = (element: Element, detail: number) =>
    act(() => {
      element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail }));
    });
  const press = (key: string) =>
    act(() => {
      document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
    });

  beforeAll(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    phone = true;
    mediaListeners = [];
    (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
      get matches() {
        return phone && query.includes("max-width");
      },
      media: query,
      addEventListener: (_type: string, listener: () => void) => mediaListeners.push(listener),
      removeEventListener: jest.fn(),
    }));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
    toolbar = await renderToolbar(root, ChannelComposer);
    toggle = toolbar.querySelector<HTMLButtonElement>("button[aria-label='Text formatting']")!;
    menu = toolbar.querySelector<HTMLElement>(".trix-format-menu")!;
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it("puts the formatting buttons in a popover outside the scrolling row", () => {
    expect(toggle).not.toBeNull();
    expect(toggle.closest(".trix-button-row")).not.toBeNull();
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(toggle.getAttribute("aria-controls")).toBe(menu.id);
    expect(menu.getAttribute("role")).toBe("group");
    expect(menu.getAttribute("aria-label")).toBe("Text formatting");
    expect(menu.hidden).toBe(true);
    // Inside trix-toolbar so Trix still handles the buttons, outside the row
    // so its overflow doesn't clip the popover
    expect(menu.parentElement).toBe(toolbar);
    expect(menu.closest(".trix-button-row")).toBeNull();
    // Each keeps its name and is reachable with Tab
    const names = [...menu.querySelectorAll("button")].map((button) => [button.title, button.tabIndex]);
    expect(names).toEqual([
      ["Bold", 0],
      ["Italic", 0],
      ["Strikethrough", 0],
      ["Code", 0],
      ["Bullets", 0],
      ["Numbers", 0],
    ]);
    // Link, attach, Create poll, Send later and send stay in the row
    const row = toolbar.querySelector(".trix-button-row")!;
    for (const name of ["Create poll", "Send later", "Send message"]) {
      expect(row.querySelector(`button[aria-label='${name}']`)).not.toBeNull();
    }
  });

  it("opens from the keyboard into its first button, moves with the arrows and closes back to Aa on Escape", () => {
    toggle.focus();
    click(toggle, 0);
    expect(menu.hidden).toBe(false);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(menu.querySelector(".trix-button--icon-bold"));

    press("ArrowRight");
    expect(document.activeElement).toBe(menu.querySelector(".trix-button--icon-italic"));
    press("ArrowLeft");
    press("ArrowLeft");
    expect(document.activeElement).toBe(menu.querySelector(".trix-button--icon-number-list"));

    press("Escape");
    expect(menu.hidden).toBe(true);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(document.activeElement).toBe(toggle);
  });

  it("opens from a tap without taking focus from the editor and closes on a tap elsewhere", () => {
    const editor = toolbar.parentElement!.querySelector<HTMLElement>("trix-editor")!;
    editor.focus();
    const mousedown = new MouseEvent("mousedown", { bubbles: true, cancelable: true });
    act(() => {
      toggle.dispatchEvent(mousedown);
    });
    expect(mousedown.defaultPrevented).toBe(true);
    click(toggle, 1);
    expect(menu.hidden).toBe(false);
    expect(document.activeElement).toBe(editor);

    act(() => {
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    });
    expect(menu.hidden).toBe(true);
  });

  it("toggles the format when a button in it is pressed with the keyboard", () => {
    const editorElement = toolbar.parentElement!.querySelector("trix-editor") as unknown as {
      editor: { attributeIsActive: (name: string) => boolean };
    };
    toggle.focus();
    click(toggle, 0);
    const bold = menu.querySelector(".trix-button--icon-bold")!;
    click(bold, 0);
    expect(editorElement.editor.attributeIsActive("bold")).toBe(true);
  });

  it("puts the desktop row back when the screen widens", () => {
    phone = false;
    act(() => mediaListeners.forEach((listener) => listener()));
    expect(buttonOrder(toolbar)).toEqual(EXPECTED_ORDER);
    expect(toolbar.querySelector(".trix-format-menu, .trix-button--icon-format")).toBeNull();
    expect(toolbar.querySelector<HTMLButtonElement>(".trix-button--icon-bold")!.tabIndex).toBe(-1);

    phone = true;
    act(() => mediaListeners.forEach((listener) => listener()));
    expect(buttonOrder(toolbar)).toEqual(PHONE_ROW);
  });
});
