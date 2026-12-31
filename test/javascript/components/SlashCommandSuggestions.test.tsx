/**
 * "/" at the start of the composer lists the slash commands, each
 * with a hint, in the mention list's listbox. The arrow keys move, and Enter
 * puts the command in the composer instead of sending.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { TrixEditor } from "../../../app/javascript/react/components/editor/TrixEditor";
import {
  SLASH_COMMANDS,
  type SlashCommand,
} from "../../../app/javascript/react/lib/utils/slashCommands";

// Trix does not run in jsdom. The other editor hooks are stubbed; the real
// useSlashCommandAutocomplete runs against a fake Trix editor object.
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

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe("slash command suggestions", () => {
  let container: HTMLDivElement;
  let root: Root;
  let text: string;
  let range: [number, number];

  beforeEach(() => {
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
  const listbox = () =>
    document.querySelector<HTMLElement>(
      '[role="listbox"][aria-label="Command suggestions"]'
    );
  const options = () =>
    Array.from(document.querySelectorAll<HTMLElement>('[role="option"]'));
  const selected = () =>
    options().find((o) => o.getAttribute("aria-selected") === "true");

  const renderEditor = async (commands: SlashCommand[] = SLASH_COMMANDS) => {
    await act(async () => {
      root.render(
        <TrixEditor
          inputId="message_content_1"
          inputName="message[content]"
          uploadUrl="/u"
          deleteUrl="/d"
          slashCommands={commands}
        />
      );
    });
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

  it("lists every command with its arguments and hint for a slash", async () => {
    await renderEditor();
    await type("/");

    expect(listbox()).not.toBeNull();
    expect(options().map((o) => o.textContent)).toEqual([
      "/shrug [text]Send your text followed by ¯\\_(ツ)_/¯",
      "/me [action]Send an action, e.g. /me is stepping out",
      "/topic [text]Set the channel topic",
      "/status [emoji] [text]Set your status; /status clear removes it",
      "/awayAppear away: others don't see you online",
      "/activeShow others when you're online",
      "/remind me [when] to [text]Set a reminder, e.g. /remind me in 20 minutes to call Bo; /remind list shows yours",
      "/dnd [duration]Pause notifications, e.g. /dnd 1 hour; /dnd off resumes",
      "/muteMute this conversation",
      "/unmuteUnmute this conversation",
      "/leaveLeave this channel",
      "/join #channelJoin a channel and open it",
      "/open #channel or @personOpen a channel or a direct message",
      "/invite @person [@person…]Add people to this channel",
      "/msg @person [text]Open a direct message, with your text in its composer",
      "/dm @person [text]The same as /msg",
      "/search [text]Search messages",
      "/archiveArchive this channel",
      "/collapseHide every image, video and link preview in this conversation",
      "/expandShow every image, video and link preview in this conversation",
      "/whoList the members of this conversation",
      "/remove @personRemove someone from this channel",
      "/kick @personThe same as /remove",
      "/rename [new name]Rename this channel",
      "/shortcutsShow the keyboard shortcuts",
      "/prefsOpen Preferences, your settings",
      "/invite_peopleInvite people to the organization by email",
      "/darkmodeTurn dark mode on or off",
      "/savedOpen your saved items",
    ]);
    expect(selected()?.textContent).toMatch(/^\/shrug/);
    expect(editor().getAttribute("aria-expanded")).toBe("true");
    expect(editor().getAttribute("aria-controls")).toBe(listbox()!.id);
    expect(editor().getAttribute("aria-activedescendant")).toBe(selected()!.id);
  });

  it("lists a bot's commands after the built-ins, with the bot's name, and Enter fills it in", async () => {
    const deploy = {
      name: "deploy",
      args: "[env]",
      hint: "Deploy to an environment",
      botName: "Deploybot",
    };
    const page = { name: "page-oncall", hint: "", botName: "Pagerbot" };
    await renderEditor([...SLASH_COMMANDS, deploy, page]);
    await type("/");

    const texts = options().map((o) => o.textContent);
    expect(texts.slice(0, SLASH_COMMANDS.length)).toEqual(
      SLASH_COMMANDS.map((c) => expect.stringMatching(`^/${c.name}`))
    );
    expect(texts.slice(SLASH_COMMANDS.length)).toEqual([
      "/deploy [env]Deploy to an environmentDeploybot",
      "/page-oncallPagerbot",
    ]);
    expect(
      document.querySelectorAll('[data-testid="command-bot-name"]')
    ).toHaveLength(2);
    expect(new Set(options().map((o) => o.id)).size).toBe(texts.length);

    await type("/dep");
    expect(options().map((o) => o.textContent)).toEqual([
      "/deploy [env]Deploy to an environmentDeploybot",
    ]);
    await press("Enter");
    expect(text).toBe("/deploy \n");
  });

  describe("a bot's commands that arrive after the name is typed (PCORE-687)", () => {
    const deploy = {
      name: "deploy",
      args: "[env]",
      hint: "Deploy to an environment",
      botName: "Deploybot",
    };
    const loadBotCommands = async () => {
      await act(async () => {
        root.render(
          <TrixEditor
            inputId="message_content_1"
            inputName="message[content]"
            uploadUrl="/u"
            deleteUrl="/d"
            slashCommands={[...SLASH_COMMANDS, deploy]}
          />
        );
      });
    };

    it("opens the list without another keystroke", async () => {
      await renderEditor();
      editor().tabIndex = -1;
      editor().focus();
      await type("/dep");
      expect(listbox()).toBeNull();

      await loadBotCommands();
      expect(options().map((o) => o.textContent)).toEqual([
        "/deploy [env]Deploy to an environmentDeploybot",
      ]);
      await press("Enter");
      expect(text).toBe("/deploy \n");
    });

    it("leaves it closed once the composer has lost focus", async () => {
      await renderEditor();
      await type("/dep");

      await loadBotCommands();
      expect(listbox()).toBeNull();
    });
  });

  it("narrows the list as the name is typed", async () => {
    await renderEditor();
    await type("/st");

    expect(options().map((o) => o.textContent)).toEqual([
      "/status [emoji] [text]Set your status; /status clear removes it",
    ]);
  });

  it("offers only the commands it is given", async () => {
    await renderEditor(SLASH_COMMANDS.filter((c) => c.name !== "topic"));
    await type("/t");

    expect(listbox()).toBeNull();
  });

  it("closes for unknown commands, once arguments start and mid-message", async () => {
    await renderEditor();
    await type("/zzz");
    expect(listbox()).toBeNull();
    await type("/shrug ok");
    expect(listbox()).toBeNull();
    await type("hi /sh");
    expect(listbox()).toBeNull();
    expect(editor().hasAttribute("aria-expanded")).toBe(false);
  });

  it("moves with the arrow keys and puts the command in the composer on Enter", async () => {
    await renderEditor();
    await type("/s");

    await press("ArrowDown");
    expect(selected()?.textContent).toMatch(/^\/status/);
    await press("ArrowDown");
    expect(selected()?.textContent).toMatch(/^\/search/);
    await press("ArrowDown");
    expect(selected()?.textContent).toMatch(/^\/shortcuts/);
    await press("ArrowDown");
    expect(selected()?.textContent).toMatch(/^\/saved/);
    await press("ArrowDown");
    expect(selected()?.textContent).toMatch(/^\/saved/);
    await press("ArrowUp");
    await press("ArrowUp");
    await press("ArrowUp");
    await press("ArrowUp");
    expect(selected()?.textContent).toMatch(/^\/shrug/);

    const enter = await press("Enter");
    expect(enter.defaultPrevented).toBe(true);
    expect(text).toBe("/shrug \n");
    expect(listbox()).toBeNull();
  });

  it("closes on Escape and leaves the text", async () => {
    await renderEditor();
    await type("/a");
    await press("Escape");

    expect(listbox()).toBeNull();
    expect(text).toBe("/a\n");
  });

  it("is off without commands", async () => {
    await renderEditor([]);
    await type("/");

    expect(listbox()).toBeNull();
  });
});
