/**
 * On a phone, Edit on your message loads it into the composer under an
 * "Editing message ×" bar, as in Slack, instead of the edit dialog
 * (PCORE-764). Send saves it with messagesService.update, × goes back to the
 * draft, and the edit's text is never saved as the draft. Runs the real
 * Trix, draft and submission hooks.
 */
import { act } from "react";
import { createRoot, Root } from "react-dom/client";
import { MessageForm } from "../../../app/javascript/react/components/messages/MessageForm";
import { ThreadReplyForm } from "../../../app/javascript/react/components/messages/ThreadPanel/ThreadReplyForm";
import {
  composerKey,
  editsInComposer,
  startComposerEdit,
} from "../../../app/javascript/react/lib/hooks/useComposerEdit";
import { messagesService } from "../../../app/javascript/react/lib/services/messages";
import { draftKey, readDraft, writeDraft } from "../../../app/javascript/react/lib/utils/drafts";
import type { TrixEditorElement } from "../../../app/javascript/react/lib/types/trix";
import type { Message } from "../../../app/javascript/react/types";
import { toast } from "sonner";

// jsdom's ElementInternals has no setValidity, which form-associated Trix needs
delete (window as { ElementInternals?: unknown }).ElementInternals;
// eslint-disable-next-line @typescript-eslint/no-require-imports
require("trix");

jest.mock("../../../app/javascript/react/lib/hooks/useSlashCommands", () => ({
  useSlashCommands: () => ({ commands: [], intercept: undefined }),
}));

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

jest.mock("../../../app/javascript/react/lib/services/messages", () => ({
  messagesService: { update: jest.fn(), replies: jest.fn() },
}));

jest.mock("../../../app/javascript/react/lib/api", () => ({
  ...jest.requireActual("../../../app/javascript/react/lib/api"),
  __esModule: true,
  default: { post: jest.fn() },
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

jest.mock("sonner", () => ({
  toast: { success: jest.fn(), error: jest.fn(), info: jest.fn() },
}));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const update = messagesService.update as jest.Mock;

const mine = (overrides: Partial<Message> = {}): Message =>
  ({
    id: 5,
    channel_id: 3,
    content: "<div>My own words</div>",
    user: { id: 2, name: "Ada" },
    created_at: new Date().toISOString(),
    ...overrides,
  }) as Message;

const setPhone = (phone: boolean) => {
  (window.matchMedia as jest.Mock).mockImplementation((query: string) => ({
    matches: phone && query.includes("max-width"),
    media: query,
    onchange: null,
    addListener: jest.fn(),
    removeListener: jest.fn(),
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
    dispatchEvent: jest.fn(),
  }));
};

describe("editing a message in the composer", () => {
  let container: HTMLDivElement;
  let root: Root;
  const channelDraft = draftKey(2, 1, "channel", 3);

  beforeAll(() => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    window.localStorage.clear();
    setPhone(true);
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await customElements.whenDefined("trix-editor");
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  const settle = (ms = 100) =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });

  const renderComposer = async (props: { channelArchived?: boolean } = {}) => {
    await act(async () => {
      root.render(
        <MessageForm channelId={3} organizationId={1} userId={2} {...props} />
      );
    });
    // useTrixToolbar sets up the toolbar 50ms after trix-initialize
    await settle();
  };

  const editor = () => container.querySelector<TrixEditorElement>("trix-editor")!;
  const text = () => editor().editor!.getDocument().toString().trim();
  const bar = () => container.querySelector("[data-testid='composer-edit-bar']");
  const sendButton = () =>
    container.querySelector<HTMLButtonElement>("[data-trix-send-button]")!;

  const startEdit = async (onSaved = jest.fn(), message = mine()) => {
    let started = false;
    await act(async () => {
      started = startComposerEdit(composerKey("channel", 3), { message, onSaved });
    });
    return started;
  };

  const submit = async () => {
    await act(async () => {
      container
        .querySelector("form")!
        .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await settle(50);
  };

  it("is for phones only", () => {
    expect(editsInComposer()).toBe(true);
    setPhone(false);
    expect(editsInComposer()).toBe(false);
  });

  it("loads the message with an Editing message bar, the caret at its end, and Send as Save", async () => {
    writeDraft(channelDraft, "<div>Half a thought</div>");
    await renderComposer();
    expect(text()).toBe("Half a thought");
    expect(sendButton().getAttribute("aria-label")).toBe("Send message");

    expect(await startEdit()).toBe(true);

    expect(bar()?.textContent).toContain("Editing message");
    expect(text()).toBe("My own words");
    expect(document.activeElement).toBe(editor());
    const end = "My own words".length;
    expect(editor().editor!.getSelectedRange()).toEqual([end, end]);
    expect(sendButton().getAttribute("aria-label")).toBe("Save");
    expect(sendButton().hasAttribute("data-editing")).toBe(true);
    // No poll or Send later while editing
    expect(container.querySelector("button[aria-label='Create poll']")).toBeNull();
  });

  it("saves with messagesService.update, then the composer has the draft back", async () => {
    writeDraft(channelDraft, "<div>Half a thought</div>");
    await renderComposer();
    const onSaved = jest.fn();
    const saved = mine({ content: "<div>My edited words</div>" });
    update.mockResolvedValue({ success: true, message: saved });
    await startEdit(onSaved);

    await act(async () => {
      editor().editor!.loadHTML("<div>My edited words</div>");
    });
    // Longer than the draft's save delay: the edit isn't saved as the draft
    await settle(1100);
    expect(readDraft(channelDraft)).toBe("<div>Half a thought</div>");

    await submit();

    expect(update).toHaveBeenCalledWith(3, 5, {
      content: "<div>My edited words</div>",
    });
    expect(onSaved).toHaveBeenCalledWith(saved);
    expect(bar()).toBeNull();
    expect(text()).toBe("Half a thought");
    expect(sendButton().getAttribute("aria-label")).toBe("Send message");
    expect(readDraft(channelDraft)).toBe("<div>Half a thought</div>");
  });

  it("leaves the composer empty after a save when there was no draft", async () => {
    await renderComposer();
    update.mockResolvedValue({ success: true, message: mine() });
    await startEdit();

    await submit();

    expect(update).toHaveBeenCalled();
    expect(bar()).toBeNull();
    expect(text()).toBe("");
    expect(readDraft(channelDraft)).toBeNull();
  });

  it("× goes back to the draft without saving", async () => {
    writeDraft(channelDraft, "<div>Half a thought</div>");
    await renderComposer();
    await startEdit();
    await act(async () => {
      editor().editor!.loadHTML("<div>Changed my mind</div>");
    });

    await act(async () => {
      container.querySelector<HTMLButtonElement>("button[aria-label='Cancel editing']")!.click();
    });
    await settle(1100);

    expect(update).not.toHaveBeenCalled();
    expect(bar()).toBeNull();
    expect(text()).toBe("Half a thought");
    expect(readDraft(channelDraft)).toBe("<div>Half a thought</div>");
  });

  it("keeps the edit open with its text when the save fails", async () => {
    await renderComposer();
    update.mockResolvedValue({ success: false });
    await startEdit();

    await submit();

    expect(bar()).not.toBeNull();
    expect(text()).toBe("My own words");
  });

  it("refuses to save an empty message", async () => {
    await renderComposer();
    await startEdit();
    await act(async () => {
      editor().editor!.loadHTML("");
    });

    await submit();

    expect(update).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("Message content cannot be empty");
    expect(bar()).not.toBeNull();
  });

  it("isn't offered by an archived channel's composer, or once the composer is gone", async () => {
    await renderComposer({ channelArchived: true });
    expect(await startEdit()).toBe(false);

    act(() => root.unmount());
    root = createRoot(container);
    expect(await startEdit()).toBe(false);
  });

  it("edits a reply in the thread's composer", async () => {
    const threadDraft = draftKey(2, 1, "thread", 9);
    writeDraft(threadDraft, "<div>A reply in progress</div>", 3);
    const reply = mine({ id: 11, thread_root_id: 9, content: "<div>Old reply</div>" });
    const saved = { ...reply, content: "<div>New reply</div>" };
    update.mockResolvedValue({ success: true, message: saved });
    const onSaved = jest.fn();
    await act(async () => {
      root.render(
        <ThreadReplyForm
          channelId={3}
          rootMessageId={9}
          organizationId={1}
          userId={2}
          formRef={{ current: null }}
          repliesContainerRef={{ current: null }}
          onReplyAdded={jest.fn()}
          setReplies={jest.fn()}
          alsoSendLabel="Also send to #general"
        />
      );
    });
    await settle();
    expect(text()).toBe("A reply in progress");

    await act(async () => {
      startComposerEdit(composerKey("thread", 9), { message: reply, onSaved });
    });
    expect(bar()).not.toBeNull();
    expect(text()).toBe("Old reply");
    expect(container.querySelector("[data-testid='also-send-to-channel']")).toBeNull();

    await act(async () => {
      editor().editor!.loadHTML("<div>New reply</div>");
    });
    await submit();

    expect(update).toHaveBeenCalledWith(3, 11, { content: "<div>New reply</div>" });
    expect(messagesService.replies).not.toHaveBeenCalled();
    expect(onSaved).toHaveBeenCalledWith(saved);
    expect(bar()).toBeNull();
    expect(text()).toBe("A reply in progress");
  });
});
